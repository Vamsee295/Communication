# 👻 Ghostline

Private messaging, voice and video calls.

> **What is encrypted today:** calls are encrypted between the two devices. Messages and files are encrypted on the
> way to the server and only members of a chat can open them, but **the server can read them**. End-to-end
> encryption for messages, files and groups is built but not switched on.

---

## 🏗️ System Architecture

Ghostline strictly separates identity authentication from application data and binary storage:

```
┌─────────────────────────────────────────────────────────────┐
│                       Ghostline Client                      │
│        (Web PWA · Android Capacitor · Desktop Web)          │
└──────────────┬──────────────────────────────┬───────────────┘
               │ (JWT Auth Only)              │ (REST / Realtime / Calls)
               ▼                              ▼
┌──────────────────────────────┐ ┌─────────────────────────────┐
│        Supabase Auth         │ │    Ghostline App Server     │
│   (Identity & Credentials)   │ │  (TanStack Start / Nitro)   │
└──────────────────────────────┘ └──────────────┬──────────────┘
                                                │ (Pooled Queries)
                                                ▼
                                 ┌─────────────────────────────┐
                                 │       Neon PostgreSQL       │
                                 │   (Single Source of Truth)  │
                                 │ Messages · Profiles · Media │
                                 │ Calls · Online state        │
                                 └─────────────────────────────┘
```

* **Supabase**: sign-in, and passing small live signals between devices. It stores no messages.
* **Neon PostgreSQL**: everything else: profiles, chats, messages, files and call history.
* **WebRTC**: calls go directly between devices when possible, encrypted with DTLS-SRTP.
* **`src/lib/e2ee`**: encrypted messages, built in stages (`docs/e2ee-plan.md`): messages, files, calls, recovery keys, safety codes and groups. Switched off (`E2EE_MESSAGES`) until reviewed.

---

## 🚀 Key Features

* **Instant Realtime Messaging**: Low-latency message delivery, edit history, message deletion, forward/reply, pin/star, reactions, and seen/read receipts.
* **Rich Media & Attachments**: Fast photo/video compression, documents/files, voice notes with live waveforms, location sharing, contact sharing, camera capture, and animated GIFs/stickers.
* **P2P Audio & Video Calling**: Real-time WebRTC audio/video calls with incoming call overlays, mute/camera controls, and call history.
* **Settings**: privacy, notifications, appearance and chat choices, kept in Neon (`user_preferences`, `scripts/settings.sql`) and enforced by the server. Deleting an account also needs `SUPABASE_SERVICE_ROLE_KEY`.
* **Vanish mode**: messages that are never saved. They pass through Supabase on the way, not yet end-to-end encrypted.
* **Devices**: see where you're signed in and sign a device out from another one.
* **Blocking and friends**: only friends can call you, add you to a group or see when you're online.
* **Responsive Mobile UX**: Native bottom-sheet presentation on mobile, touch-manipulation optimizations (zero 300ms tap delay), safe-area insets, and keyboard-aware scroll stability.

---

## 🛠️ Technology Stack

* **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons.
* **Routing & SSR**: TanStack Router, TanStack Start (Nitro SSR).
* **Database & ORM**: Neon Serverless PostgreSQL (`postgres.js`).
* **Mobile Runtime**: Capacitor 7 (Android native permissions, push, camera, and audio).
* **Testing & QA**: Vitest for units, Playwright for the browser.

---

## ⚙️ Environment Configuration

Create a `.env` file in the root directory based on `.env.example`:

```bash
# Data Repository Driver (Neon is the canonical production driver)
DATA_REPOSITORY_DRIVER="neon"

# Neon PostgreSQL Database URL
DATABASE_URL="postgresql://[user]:[password]@[endpoint].neon.tech/neondb?sslmode=require"
DATABASE_URL_UNPOOLED="postgresql://[user]:[password]@[endpoint].neon.tech/neondb?sslmode=require"

# Supabase Auth Configuration
SUPABASE_URL="https://[project-id].supabase.co"
SUPABASE_PUBLISHABLE_KEY="[publishable-key]"
SUPABASE_PROJECT_ID="[project-id]"

# Vite Public Auth Configuration
VITE_SUPABASE_URL="https://[project-id].supabase.co"
VITE_SUPABASE_PUBLISHABLE_KEY="[publishable-key]"
VITE_SUPABASE_PROJECT_ID="[project-id]"

# Web Push Notification Keys (VAPID)
VAPID_PUBLIC_KEY="[vapid-public-key]"
VAPID_PRIVATE_KEY="[vapid-private-key]"
VAPID_SUBJECT="mailto:security@ghostline.app"
```

---

## 💻 Local Development

```bash
# Install dependencies
bun install

# Run local development server
bun run dev
```

The application will be available at `http://localhost:8080`.

A new database: run `src/lib/infra/postgres/schema.sql` on it once. It's safe to run again.

---

## 📱 Android Native Build (Capacitor)

Ghostline includes native Android support with full permissions for Camera, Microphone, Location, Media, and Notifications:

```bash
# 1. Build the production client
bun run build

# 2. Sync web assets and plugins to Android project
bunx cap sync android

# 3. Open in Android Studio to build APK / AAB
bunx cap open android
```

### Android Permissions Declared:
* `CAMERA`: Camera capture and video calling.
* `RECORD_AUDIO` & `MODIFY_AUDIO_SETTINGS`: Voice notes, microphone input, and voice calls.
* `POST_NOTIFICATIONS`: Native Android background push and call alerts.
* `ACCESS_FINE_LOCATION` & `ACCESS_COARSE_LOCATION`: Location sharing in chat.
* `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`: Gallery attachments.

---

## 🧪 Testing & Verification

```bash
# Run unit and integration tests
npm test

# Run browser tests (uses your installed Chrome and a fake backend; no real data or accounts)
npm run test:browser

# Run production SSR build validation
bun run build
```

---

## 🔒 Security Model

* **Who can do what** is decided on the server for every action, and tested in `tests/unit/who-can-reach-whom.test.ts`.
* **Live signals** carry ids, never message text, and go to a private address per person.
* **Limits**: 120 messages and 30 files a minute per person, and 10 MB a file.
* **Link previews** need a signed-in user, and never connect to a private address, even through a redirect.
* **Strict Parameterized Queries**: All Neon queries are compiled via tagged template literals to eliminate SQL injection vulnerabilities.
* **Anti-Enumeration Auth**: Signup and password reset flows return generic neutral confirmations to protect user privacy.
