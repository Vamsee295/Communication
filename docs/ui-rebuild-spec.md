# Ghostline UI

**The idea: transparency means something.** Your message starts see-through and becomes solid as it is
sent, delivered and read (`--solid` in `message-bubble.tsx`). Content fades out beneath headers and
the tab bar instead of being cut by a line. Everything else stays quiet.

Avoid, because they made earlier versions look templated: cards around every group, icons in tinted
squares, coloured initials, doodle wallpaper by default, a time on every message, green for anything
that isn't an action, an unread count or your own message.

- **Entry:** no landing page. `/` goes to `/chats`, or to the sign-in card at `/auth`.
- **Theme:** every colour is a token in `src/styles.css` (light + `.dark`). Screens use
  `bg-card`, `text-muted-foreground`, `bg-primary` and so on, never raw colours.
- **Glass:** `glass` is for things that float: menus, dialogs, side panels, the message box.
  `fade-top` / `fade-bottom` are for headers and the tab bar. All need a positioned element.
- **Chat screen:** the route only puts parts together. `src/components/chat/conversation/` has one job
  per file: `use-messages` (loading), `use-live-updates` (other people, typing, vanish mode),
  `use-message-box` (writing and sending), `use-uploads` (files), `use-chat-actions` (mute, clear, leave),
  `message-list` (drawing and scroll position). It draws messages in groups of 20 and keeps only
  the groups near the screen on the page; the rest are empty boxes of the same height. Pass it
  steady callbacks (`useEvent`), or typing will redraw the conversation.
- **Live updates:** data is in Neon, which browsers can't listen to. Wrap every server action other people
  should see in `live(kind, ...)` (`lib/realtime/live-signal.ts`): the server then signals each person's
  private address, and `useLiveInbox` loads what changed. Signals carry ids, never content.
- **Shared pieces** (`src/components/ui`): `Button`, `LinkButton`, `IconButton` (needs a `label`),
  `Field`, `SearchField`, `Dialog`, `Menu`, `Row`, `Switch`. Use these before writing a `<button>`.
  Dialogs, menus and switches sit on Radix, which handles keyboard, focus and screen readers.
- **Lists:** wrap in `LoadState` so an empty message never shows while loading or after an error.
- **Type:** system fonts, sentence case. Six sizes, set in `styles.css`: `text-xs` 12, `sm` 14, `base` 16,
  `lg` 18, `xl` 24, `2xl` 40. No other size exists. Page titles use `PageTitle` (through `PageFrame`).
- **Motion:** 140 to 260 ms, `--ease-out` or `--ease-drawer`, transform and opacity only. New messages glide up from
  the message box, new reactions pop, panels and sheets follow the finger (`useDragToClose`). Switching chats
  and pages is instant: people do it all day. Everything has a still or fading version for reduced motion.
- **When something fails:** `beforeLoad` must never throw for a dropped request, or the whole app is replaced.
  A page that breaks shows `PageError` in its own place.
- **Fingers:** `Button`, `IconButton` and `LinkButton` accept a 44px touch whatever their size; give a hand-written
  small button the class `tap`. Use `pointer-coarse:` for touch sizes, never the screen width. Every control
  dims while pressed (`styles.css`). Never disable zoom.
- **Keyboard:** Android shrinks the page; iPhones cover it, so chats and sheets use `useKeyboardInset`.
- **Nothing here yet:** `Empty`: a title, one hint, at most one button. No icon, no card.
- **Layout:** ≥1024px is icon rail │ list (400px) │ what you picked, on every page (`TwoPanels`). Settings'
  pages share the `_settings` layout route, so the menu stays. People and calls open in `PersonPanel`.
  Below that, one screen at a time with a bottom tab bar on the four top-level pages. Contact and group info slide in
  from the right.
- **Bubbles:** `bubble-in` / `bubble-out`; text inside always uses `text-foreground`. One time per run
  of messages. Per-chat themes (`src/lib/chat-themes.ts`) only set `--out`.
- **New messages line:** goes above the first unread message as of opening the chat, and leaves once you
  answer (`src/lib/first-unread.ts`). A chat may only be marked read after `last_read_at` has loaded.
- **Held message:** its menu passes the message to `Dialog` as `behind`, so it stays bright.
- **Groups:** a small photo beside the last message of each person's turn.
- **Chat rows:** one line, in this order: typing, unread message, draft, last message (yours with its
  ticks). Text goes through `messagePreview`. Typing uses its own channel per chat (`lib/realtime/typing.ts`).
- **Starting a chat:** one "New chat" button; friends, groups and finding people are inside it.
- **Ticks:** one = sent, two grey = delivered, two blue = read. In a group, once that's true for everyone (`combineReceipts`).
- **Honesty:** message E2EE is not wired up, so the UI must not claim it.
