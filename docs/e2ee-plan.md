# End-to-end encrypted messages: the plan

Status: 25 December 2026. Stages 1 and 2 are built, and switched off. Replaces `docs/e2ee-wiring.md` on the branch `claude/cool-easley-5c8242`,
whose envelope idea and tests it builds on.

## The goal

Only the people in a chat can read it. Not the server, the database, Supabase or Vercel, and not us.

| | Today | After |
|---|---|---|
| Message text, stickers, locations, contacts | Server can read | Only the chat's devices |
| Photos, files, voice notes, and their names | Server can read | Only the chat's devices |
| Vanish messages | Supabase can read them in passing | Only the chat's devices |
| Calls | Encrypted between devices, but the server passes on the keys, so it could cheat | Keys are signed by each person's device |
| Who talks to whom, when, message sizes, reactions, group names, profiles | Server can see | **Still visible.** We say so. |

## How it works

Built in stage 1 and 2 from code that already exists and is tested.

1. **Each device makes its own keys.** The private ones never leave it. The server only gets the public ones.
2. **Sending:** the message is locked with a fresh random key. That key is then locked separately for every device of
   everyone in the chat, including the sender's other devices. The sender's device signs the whole thing.
3. **The server stores a sealed envelope** it can't open, change, move to another chat or credit to someone else.
4. **Reading:** each device opens its own copy of the key, checks the signature, and shows the message.

Primitives: X25519, Ed25519, HKDF-SHA256 and AES-256-GCM, all from the browser itself, so private keys can be used but never
read. Needs Chrome 137, Firefox 130 or Safari 17, or later.

### Why this and not the Signal protocol

| Option | Verdict |
|---|---|
| **Sealed envelope per device** (`message-crypto.ts` on the branch) | **Chosen.** Small enough to review, works for groups and several devices. |
| `@signalapp/libsignal-client` | The real thing, but AGPL-licensed and made for Node and native apps, not browsers. |
| `@open-e2ee/signal-protocol-sdk` | One maintainer, already on version 15. Too risky to trust with this. |
| `ts-mls` (the MLS standard) | The best upgrade later: adds forward secrecy, made for groups. Needs vetting first. |

The price: **no forward secrecy.** Someone who steals a device's keys can open the old messages sent to that device.
Envelopes carry a version number, so MLS can replace this later without losing chats.

## What changes for people

- **Search** looks through messages already on the device. The server can't search what it can't read.
- **Edit and forward** are done by the device: it locks a new copy. The server must stop copying text itself.
- **Link previews** tell our server which link was sent. In encrypted chats they're off unless the sender turns them on.
- **Old messages stay as they are.** The server has already seen them. A line in the chat shows where encryption starts.
- **Clearing the browser deletes the keys**, and with them the history, unless there is a recovery key (stage 4).
- Notifications already say only "New message", so nothing changes there.

## Stages

Each is its own commit with tests, behind a server switch (`E2EE_MESSAGES`), so nothing changes until it's turned on.

1. **Device keys. Built.** `useThisDevice` makes keys at sign-in (`e2ee/keys.ts`, `e2ee/key-store.ts`) and registers the public
   ones (`DeviceKeyService`). Signing out erases them. The envelope (`e2ee/message-crypto.ts`) is written and tested, not yet
   used. Neon gets one table, `device_keys`, and one column, `messages.e2ee_envelope`: run `scripts/e2ee-stage-1.sql`.
   Public keys are never deleted with a device, or its old messages couldn't be checked.
2. **One-to-one messages. Built.** Screens import from `lib/sealed-messages.ts`, never from `chat.functions.ts`: it locks on the way
   out and opens on the way in, so the rest of the app only sees text. `SealService` is the server's side. A chat is encrypted once
   both people have a device with keys, and never goes back. **The server refuses readable text in an encrypted chat**, and the
   sending device refuses too, because it remembers (`ghostline.encrypted.*`), so a dishonest server can't quietly turn it off.
   What a message replies to is sealed with it. Readable messages that turn up later are labelled "Not encrypted".
   Edits, forwards and search happen on the device. Link previews are off in encrypted chats.
   Limits: search reads back 2,000 messages in a chat, and 100 in each of 20 chats from the list; the server could show an
   edited message's older version; devices unused for 60 days are left out.
   **The switch:** `E2EE_MESSAGES=true` on the server. Leave it off until stages 3 to 5 are done.
3. **Files, vanish mode and calls.** Lock files and their names before upload (`attachment-crypto-service.ts`). Send vanish
   messages as envelopes. Sign call setup with the device key.
4. **Recovery and new devices.** A recovery key, shown once, protects an encrypted backup of the message keys. Signing in on
   a new device asks for it, or for approval from an old device. We can't reset it, and the app must say so.
5. **Checking each other.** A safety code to compare in person, and a warning in the chat when someone's keys change.
   Without this, a dishonest server could slip in a device of its own.
6. **Groups.** The same envelope for every member's devices. New members can't read what came before. Removed members and
   signed-out devices get nothing new.
7. **Switch it on.** For new chats, then all. Update the privacy text in the app and the README. Only then may either say
   "end-to-end encrypted".

Don't switch it on for everyone before stages 4 and 5: people would lose their history, or trust something unchecked.

## Honest limits

- **A website can change its own code.** Someone who controls our server could serve a version that leaks messages. Every
  web messenger has this. The Android app only helps once it carries its own code instead of loading the site.
- **A person who can open the chat can still screenshot or copy it.**
- **Get an outside review** by someone who knows cryptography before promising this to people who depend on it.
