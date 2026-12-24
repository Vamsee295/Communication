# Ghostline UI

WhatsApp-style messenger layout with Ghostline's own name, mark and wallpaper.
Replaces the "Paper & Ink" design (see git history).

- **Entry:** no landing page. `/` goes to `/chats`, or to the sign-in card at `/auth`.
- **Theme:** every colour is a token in `src/styles.css` (light + `.dark`). Screens use
  `bg-card`, `text-muted-foreground`, `bg-primary` and so on, never raw colours.
- **Type:** system fonts, sentence case. Nothing below 11px; 11px only for bubble times.
- **Layout:** ≥1024px is icon rail │ chat list (400px) │ conversation. Below that, one screen
  at a time with a bottom tab bar on the four top-level pages. Contact and group info slide in
  from the right.
- **Bubbles:** `bubble-in` / `bubble-out`, plus `tail-in` / `tail-out` on the first of a run.
  Both are light tints, so text inside a bubble always uses `text-foreground`.
  Per-chat themes (`src/lib/chat-themes.ts`) only swap the outgoing tint.
- **Ticks:** one = sent, two grey = delivered, two blue = read.
- **Honesty:** message E2EE is not wired up, so the UI must not claim it.
