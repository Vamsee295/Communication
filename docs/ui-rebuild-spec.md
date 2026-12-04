# Ghostline UI Rebuild — Spec

Goal: a WhatsApp/Instagram-class end-to-end-encrypted messenger in the
"paper & ink" design language of vamsee.tech / mimo-music.vercel.app.
**UI rebuild only first.** Server functions, services, repositories and
E2EE (`src/lib/**`) stay as they are; screens are re-skinned and re-laid-out on top.

Decisions (2026-11-09):
- Fidelity: same system, *calmer* — loud treatment (Anton, hard shadow, 2.5px ink border)
  on headers, buttons, cards, sheets; message bubbles and list rows stay quiet.
- Themes: **Paper** (light) + **Night** (dark) only. Clay accent is the brand.
  Remove the accent picker and `blue-dim`.
- Scope: Phase 1–3 = UI rebuild + fixes. Phase 4 = Stories (24h, E2EE) and Notes/status.
  No reels/feed.

## 1. Design tokens (from the reference sites, measured)

| Token | Paper | Night | Use |
|---|---|---|---|
| `--paper` | `#f5efe6` | `#151311` | app background |
| `--paper2` | `#ece3d4` | `#1e1b18` | sidebar, inset areas |
| `--card` | `#fbf8f2` | `#24201c` | cards, sheets, incoming bubble |
| `--ink` | `#191614` | `#f5efe6` | text, borders, shadows |
| `--body` | `#191614c7` | `#f5efe6c7` | secondary text |
| `--mute` | `#1916148f` | `#f5efe68f` | tertiary text, timestamps |
| `--line` | `#19161424` | `#f5efe624` | hairline dividers |
| `--accent` | `#c8603a` | `#f08a5d` | brand, outgoing bubble, active tab |
| `--accent-d` | `#a34a28` | `#c8603a` | pressed |
| `--accent-muted` | `#fbede5` | `#3a241b` | selected row, unread pill bg |
| `--teal` | `#2f6f6a` | `#7cc9b2` | "encrypted"/online/success |
| `--gold` | `#e3a72f` | `#e3a72f` | starred, pinned |
| `--bw` | `2.5px` | | loud border width |
| `--sh` | `5px 6px 0 var(--ink)` | | loud shadow (small: `2px 3px 0`) |

Night uses the portfolio's dark band (`--night #151311`); in Night the hard shadow is
`#000` and borders become `--line`-strength to avoid glare.

Map onto existing shadcn variables in `src/styles.css` (`--background`→paper,
`--card`→card, `--primary`→accent, `--border`→line …) so `src/components/ui/*` restyle for free.

## 2. Type

| Role | Font | Example |
|---|---|---|
| Display (page titles, empty states) | **Anton**, uppercase, `-0.02em` | `CHATS`, `CALLS` |
| Labels / tabs / buttons | **Barlow Condensed** 600, uppercase, `0.04em` | `NEW GROUP` |
| Body, messages, inputs | **Inter** 400/500 | message text |
| Meta (timestamps, section numbers, key fingerprints) | **JetBrains Mono** | `01 / PINNED`, `05:14 PM` |
| Hand-written accents (sparingly) | **Caveat** | `hi, vamsee ↓` greeting, empty-state notes |

Signature motif: highlighted word in a clay block — e.g. `PRIVATE` in
`ALL CHATS, PRIVATE.` — used once per screen at most.

## 3. Components

- **Button primary**: clay fill, ink `--bw` border, radius 12, `--sh` small; press = translate(2px,3px) + shadow 0.
- **Button secondary**: card fill, same border/shadow.
- **Card / sheet / dialog**: card fill, `--bw` ink border, radius 16, `--sh`.
- **List row (chat, call, contact)**: no border, no shadow; 64px; avatar 48; hover/selected = `--accent-muted`. Quiet.
- **Message bubbles**: outgoing = clay fill, white text; incoming = card fill + 1px `--line` border. Radius 18 with tail corner 6. No hard shadow.
- **Input / composer**: card fill, 2px ink border, radius 14, small hard shadow on focus only.
- **Avatar**: circle, 2px ink ring; story ring = clay ring with 2px paper gap (Phase 4).
- **Section header**: mono `01 / PINNED` style.
- **Tab bar (mobile)**: paper2 at 85% + blur, top ink border, Barlow labels, active = clay icon + label.
- **Toasts (sonner)**: card + ink border + small shadow.
- **Encryption marks**: teal lock + mono chip, consistent everywhere (header, call screen, devices).
  The chip says **"Private"** until message E2EE is actually wired: as of 2026-11-09 nothing in
  the send/receive path calls `src/lib/e2ee/*`, and the app's own privacy copy says so. Only switch
  the label to "E2EE" when that lands.

Motion: press feedback 120ms; sheets/drawers spring; respect `prefers-reduced-motion`.

## 4. Layout shell

- **Desktop ≥1024px**: 3 columns, always mounted — rail (72px icons; 240px expanded like Mimo) │ list (360px) │ detail. Opening a chat renders in the detail pane; the list never unmounts. Group/contact info opens as a 4th right panel (360px) instead of a modal.
- **Tablet 768–1023px**: list │ detail, rail collapses into the list header.
- **Mobile <768px**: single stack, bottom tab bar on top-level tabs only, back button on pushed screens only.
- One content width for non-chat pages: `max-w-2xl`.

Tabs: **Chats · Calls · People · Settings** (Phase 4 adds a Stories strip above Chats, not a tab).

## 5. Screens (rebuild list)

| Screen | Route | Notes |
|---|---|---|
| Landing | `/` | Portfolio-style hero `PRIVATE CHATS THAT STAY PRIVATE.`, ticker band, numbered feature cards |
| Auth / verify / forgot / reset | `/auth…` | Split: Anton headline left, ink-bordered card form right. **Fix hydration mismatch.** |
| Onboarding | `/onboarding` | Username + avatar + "your keys were created" step showing fingerprint (mono) |
| Chat list | `/chats` | Search, filter chips (All · Unread · Groups · Archived), pinned section, unread pill |
| Conversation | `/chats/$id` | Lives in detail pane on desktop. Empty state for new chats. Day dividers. Single pin indicator. |
| Group / contact info | panel | Members, media, E2EE safety number, mute, vanish, block/leave |
| Calls | `/calls` | Grouped by contact (`Vamsee ×3`), multi-select delete, call screen restyled |
| People | `/contacts` | Tabs Friends · Requests · Find; disambiguate same-name friends by @username prominence |
| Settings | `/settings` | Grouped cards: Account, Privacy, Encryption, Appearance (Paper/Night/System), Notifications, Devices |
| Profile, Devices, Starred, Blocked, Change password | | Same page frame, back button, `max-w-2xl`; Devices collapses revoked list |

## 6. Issues to fix during rebuild (from UI audit)

1. Desktop: opening a chat drops sidebar + list → fixed by §4 shell.
2. Inconsistent page widths (`max-w-md/xl/2xl`/full) → single page frame.
3. Back button / bottom nav inconsistency (Contacts has back, Blocked has none, Starred lacks tab bar).
4. `/auth` hydration mismatch (`<Suspense>` vs `<main>` in `AuthPage`).
5. Empty group chat shows blank pane → empty state.
6. Duplicate group icon next to group name (avatar already shows it).
7. Pinned message marked twice (banner + 📌 in bubble meta).
8. Calls list: repeated rows per contact, per-row trash → grouped + multi-select.
9. Devices: 20 revoked rows dumped under active → collapsed section; Android shown as "web".
10. Tab titles: Chats/Contacts/Devices/Starred use generic landing title.
11. Splash on every full load (>3s cold) → show only on first app boot / PWA launch.
12. Noisy `createServerFn().inputValidator()` deprecation warnings → `.validator()`.
13. `chats.$conversationId.tsx` is 2,893 lines → split into header / list / composer / sheets while rebuilding.

## 7. Phases

1. **Foundation**: tokens + fonts in `styles.css`, theme hook → Paper/Night/System, restyle `components/ui/*`, new layout shell (§4), page frame. Fix 2, 3, 10, 11, 12.
2. **Core messaging**: chat list, conversation (split file), composer, bubbles, attachments, voice, info panel. Fix 1, 5, 6, 7, 13.
3. **Everything else**: calls + call UI, people, settings, profile, devices, starred, blocked, auth, onboarding, landing. Fix 4, 8, 9.
4. **New features**: Stories (24h, E2EE media via existing attachment-crypto + relay), Notes/status on avatars.

Each phase ends with: `npx vitest run` green, browser walk at 375 / 800 / 1440 in Paper and Night.

Tracking note: `src/routes/_authenticated/**` keeps its data-fetching (server fns, query keys) —
only JSX/CSS changes in phases 1–3, so the 43 unit test files stay valid.
