<p align="center">
  <img src="public/favicon.svg" alt="POMO logo" width="68" height="68" />
</p>

<h1 align="center">POMO</h1>

<p align="center">
  <strong>Persian-only (RTL) late-night study hub for small exam groups — built with React 19, Vite, Tailwind v4, and Supabase.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.0-red.svg" alt="License: MITNC-1.0" /></a>
  <a href=".github/workflows/ci.yml"><img src="https://github.com/MDaV05/POMO/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white" alt="Vite 6" />
  <img src="https://img.shields.io/badge/Supabase-Postgres%20%7C%20Auth%20%7C%20Realtime-3FCF8E?logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/UI-Persian%20RTL-f5c46b" alt="Persian RTL" />
</p>

<p align="center">
  <img src="docs/screenshots/desk-dusk.png" alt="POMO Focus Studio (Dusk scene)" width="100%" />
</p>

---

## Screenshots

| Login · Warm Dusk (`dusk`) | Login · Starlit Night (`starlit`) |
| :---: | :---: |
| ![POMO Login in Dusk scene](docs/screenshots/landing-dusk.png) | ![POMO Login in Starlit scene](docs/screenshots/landing-starlit.png) |

| Lessons & Exam Countdowns | Mobile Focus Timer (`390px`) |
| :---: | :---: |
| ![POMO Lessons and Exam Countdowns](docs/screenshots/lessons-dusk.png) | <img src="docs/screenshots/mobile-390.png" alt="POMO Mobile Focus Timer" width="240" /> |

> *Screenshots show mock verification data — no real user accounts or personal data.*

---

## Features

- **3-Scene Atmospheric Focus Studio:** Switch between **Dusk** (`dusk`), **Starlit** (`starlit`), and **Noir** (`noir`), with **Lights Out** focus dimming and full Persian RTL typography (`Vazirmatn` + `IBM Plex Mono` for clocks/codes).
- **Resilient Focus Timer:** Timestamp-based **Pomodoro** (`25/5`, `50/10`, `45/15`, or custom `1–180m`) and **Stopwatch** (`240m` cap with inline 2-step confirmation at `>= 120m`) that survive page reloads and sleep.
- **Anti-AFK Pulse Check:** Post-session 90-second verification window backed by server-locked `private.session_pulses` and `SECURITY DEFINER` RPCs. Missed or bypassed claims record `signal_lost` and increment `afk_count`.
- **Hybrid Lessons & Exam Tracking:** 6 seeded default shared exam courses (`OS-1`, `OS-2`, `OS-3`, `SA`, `AI`, `LD`) plus private or group-shared custom lessons, inline page progress, **Jalali (default) & Gregorian** exam dates, countdown urgency, and auto-pace hints (`pages/day`).
- **Study Calendar (`/calendar`):** Create private or group study blocks, join/leave sessions, and launch linked focus sessions inside the `[starts_at - 15m, ends_at)` window.
- **Social Accountability:** Live **Night Shift Timeline** («شیفت شب»), ranked **Leaderboard** (`Today` / `This Week` / `All-Time` + lesson filter), per-friend telemetry drawer (Graveyard Ratio `00:00–05:00`, 24h strip, streak), and **Incident Feed** with a per-viewer **Hostility Dial** (`آرام` / `کنایه‌دار` / `تند`).
- **Notification Studio (`/notifications`):** Owner-only preferences (`public.user_notification_prefs`) with quiet hours, `suppressWhileStudying`, custom message pools, scheduled rules, and optional browser notifications.
- **Client-Side Desk Ambience & Avatars:** Web Audio synthesized rain, brown noise, vinyl crackle, and chimes (zero external audio files), plus `<canvas>` `128×128` Bayer-dithered monochrome avatars (`<= 50 KB` PNG/WebP).
- **Invite-Gated Group Access:** Username + password + signup-only invite code (`4–64` chars, uppercase/trimmed, no spaces), admin panel (`/admin`) for default courses and invite rotation, and zero public user enumeration (with an optional pre-signup Edge Function to close GoTrue pre-trigger username enumeration).

> **Content note:** The opt-in **`تند` (`unhinged`)** hostility mode in [`src/lib/i18n.ts`](src/lib/i18n.ts) intentionally contains harsh/profane Persian friend-group roast copy. Default UI copy across the rest of the app is plain everyday Persian.

---

## Architecture

```mermaid
flowchart LR
  SPA["React 19 + Vite SPA\n(Vercel Static Host)"] -->|Anon Key + JWT| Auth["Supabase Auth\n(Invite-Code Trigger / Optional Fn)"]
  SPA -->|RLS Queries & RPCs| DB["Postgres 17\npublic.* + private.*"]
  SPA <-->|WebSocket| RT["Supabase Realtime\nincidents / calendar / notification_prefs"]
  SPA -->|UUID-scoped Uploads| Store["Supabase Storage\navatars bucket (<= 50 KB)"]
  SPA -.->|Local Only| Audio["Web Audio API\nAmbient Synth"]
```

- **Frontend:** React 19, Vite 6, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), React Router 7, Zod, `date-fns` + `date-fns-jalali`, `lucide-react`.
- **Testing:** Vitest + `@testing-library/react` + `jsdom`.
- **Backend:** Supabase (Postgres 15+/17, Auth, Realtime, Storage) with zero custom server required.
- **Realtime scope:** `active_sessions` is intentionally **excluded** from `supabase_realtime` so private lesson/event UUIDs are never broadcast over Realtime. Only `incidents`, `calendar_events`, `calendar_event_participants`, and owner-filtered `user_notification_prefs` are published; active sessions refresh via the masked `get_group_active_sessions()` RPC (debounced on session-lifecycle incident events + periodic `20s` visible-tab polling).

---

## Quick Start

### 1. Supabase Setup (One-Time)

1. **Create a Supabase project** at [supabase.com](https://supabase.com) (free tier works with no credit card).
2. **Configure email confirmation:**
   - **Direct client signup (default):** In **Authentication → Providers → Email**, turn **OFF** *Confirm email* and save (required for username-based signup without SMTP).
   - **Edge Function signup (recommended, optional):** If you deploy [`supabase/functions/signup/index.ts`](supabase/functions/signup/index.ts) and set `VITE_USE_SIGNUP_FUNCTION=true` (see Step 1.6), *Confirm email* can stay **ON** or **OFF**.
3. **Run the schema:**
   - Open **SQL Editor → New query**, paste [`supabase/schema.sql`](supabase/schema.sql), and run it.
   - This idempotently creates `private.app_config` (**empty — fails closed until Step 1.5**), `private.session_pulses`, all `public.*` tables (`profiles`, `lessons`, `subjects`, `subject_progress`, `active_sessions`, `study_sessions`, `incidents`, `calendar_events`, `calendar_event_participants`, `user_notification_prefs`), explicit `GRANT`s, triggers, RLS policies, `SECURITY DEFINER` RPCs, Realtime publications (`incidents`, `calendar_events`, `calendar_event_participants`, `user_notification_prefs` — **not** `active_sessions`), and the `avatars` Storage bucket.
   - **Upgrading an existing live deployment?** Run [`supabase/patches/hardening_launch.sql`](supabase/patches/hardening_launch.sql) first (if not already applied), then run [`supabase/patches/security_audit_r1.sql`](supabase/patches/security_audit_r1.sql) (forward-only and idempotent; preserves your existing `private.app_config` row and reminds you to set `supabase_origin`), then run [`supabase/patches/optional_lesson_code.sql`](supabase/patches/optional_lesson_code.sql) to allow lessons without a code. Do **not** run `supabase/patches/calendar_fixes.sql` or `supabase/patches/non_calendar_fixes.sql` — both are superseded and now raise an exception if executed.
4. **Seed example courses (optional):**
   - Run [`supabase/seed.sql`](supabase/seed.sql) in the SQL Editor to load 6 example default courses and 8 OS subjects. Edit them later in `/admin` (or customize `seed.sql` before running).
5. **Configure `private.app_config` (required — fails closed):**
   - `schema.sql` intentionally leaves `private.app_config` **empty** so signups and avatar uploads fail closed until configured (there is no seeded default invite code).
   - Choose an invite code of `4–64` characters with **no internal whitespace**, replace `YOUR-REAL-SECRET-CODE` and `YOUR_PROJECT_REF`, and run:

   ```sql
   insert into private.app_config (id, invite_code_hash, supabase_origin)
   values (
     1,
     encode(
       extensions.digest(convert_to(upper(trim('YOUR-REAL-SECRET-CODE')), 'UTF8'), 'sha256'),
       'hex'
     ),
     'https://YOUR_PROJECT_REF.supabase.co'
   )
   on conflict (id) do update
     set invite_code_hash = excluded.invite_code_hash,
         supabase_origin = excluded.supabase_origin,
         updated_at = now();
   ```

   - `supabase_origin` is required for `profiles.avatar_url` uploads (pinned server-side to prevent cross-project avatar URLs).
   - *(Once promoted to admin, you can rotate the invite code anytime from the **Admin** tab.)*
6. **Deploy the anti-enumeration signup Edge Function (optional, recommended):**
   - Direct `supabase.auth.signUp()` rejects invalid invite codes inside a Postgres `BEFORE INSERT` trigger, which still runs after GoTrue's pre-trigger username existence check (allowing username enumeration on an open signup URL).
   - Deploying [`supabase/functions/signup/index.ts`](supabase/functions/signup/index.ts) checks the invite code first via the service-role-only `verify_signup_invite_code()` RPC (returning `403 INVALID_INVITE_CODE` uniformly on mismatch) and only then calls `auth.admin.createUser()`. *Confirm email* can remain **ON** or **OFF** in this mode.
   - Deploy with `supabase functions deploy signup --no-verify-jwt`, optionally set the `ALLOWED_ORIGIN` Edge Function secret to your deployed frontend URL for strict CORS, and set `VITE_USE_SIGNUP_FUNCTION=true` in your frontend environment (Step 2 / Step 4).

### 2. Local Development

```bash
git clone https://github.com/MDaV05/POMO.git
cd POMO
npm install
cp .env.example .env
```

Fill in `.env` from **Supabase → Project Settings → API**:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
# Optional: set to true after deploying supabase/functions/signup
# VITE_USE_SIGNUP_FUNCTION=false
```

*(Never commit `.env`, and never put `service_role` keys in any `VITE_*` variable.)*

Start the dev server:

```bash
npm run dev
```

Verify types, unit tests, and production build:

```bash
npm run typecheck
npm run test
npm run build
```

### 3. Promote Your First Admin

1. Sign up in the app UI using your username, password, and the invite code you configured in Step 1.5.
2. In **Supabase → SQL Editor**, promote your account:

   ```sql
   update public.profiles
      set is_admin = true
    where username = 'your_username';
   ```

3. Refresh the app — the **Admin** tab (`/admin`) unlocks for editing default lessons, subjects, exam dates, and rotating the invite code.

### 4. Deploy to Vercel

1. Import your fork into [Vercel](https://vercel.com) (framework preset: **Vite**).
2. Add environment variables in **Project Settings → Environment Variables**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_USE_SIGNUP_FUNCTION=true` *(optional, only after deploying `supabase/functions/signup`)*
3. Deploy. [`vercel.json`](vercel.json) configures SPA route rewrites and security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, and `Content-Security-Policy` with `script-src 'self'` enabled by [`public/theme-init.js`](public/theme-init.js)). Self-hosters can narrow `*.supabase.co` in `vercel.json` to `<YOUR_PROJECT_REF>.supabase.co`. [`public/robots.txt`](public/robots.txt) opts out Anthropic crawlers only (not general search engines) in line with `MITNC-1.0`.

---

## Project Structure

```text
├── .github/                  # CI workflow, issue templates & PR template
├── docs/screenshots/         # README preview captures (mock data)
├── public/                   # favicon.svg, manifest.webmanifest, robots.txt, theme-init.js
├── src/
│   ├── components/           # Feature modules (auth, desk, timer, lessons, calendar, social, notifications, profile, admin, layout)
│   ├── contexts/             # AuthContext, SettingsContext, StudyLiveContext
│   ├── lib/                  # i18n, dates, timerEngine, calendar, dither, validation, supabase, roastEngine, ambientAudio, timeAtmosphere, notificationPrefs
│   ├── tests/                # Vitest + jsdom unit tests
│   └── types/                # Typed Supabase database definitions
├── supabase/
│   ├── functions/signup/     # Optional anti-enumeration signup Edge Function
│   ├── schema.sql            # Full idempotent schema, RLS, triggers & RPCs
│   ├── seed.sql              # Optional default lessons & subjects
│   ├── patches/              # security_audit_r1.sql + optional_lesson_code.sql (current) + superseded historical patches
│   └── update_real_exams_1405.sql # Example migration from placeholder rows
├── DESIGN.md                 # Visual system & 3-scene tokens
├── PRODUCT.md                # Product goals, constraints & non-goals
└── spec.md                   # Engineering notes & known gotchas
```

---

## Known Caveats & Free-Tier Limits

- **Supabase free-tier pause:** Inactive free projects pause after **7 consecutive days of zero traffic**. Resume manually from the Supabase Dashboard.
- **No self-service password reset:** Username accounts map internally to `username@users.pomo.club` (never emailed). Reset forgotten passwords in **Supabase → Authentication → Users**.
- **Dashboard-created users rejected:** Creating users directly in the Dashboard without `username` and `invite_code` in `raw_user_meta_data` is blocked by `trg_pomo_validate_signup`. Sign up through the app UI.
- **Auth trigger coupling:** The invite gate runs as a `BEFORE INSERT` trigger on `auth.users` (and strips `invite_code` on update). Future Supabase Auth versions may favor a *Before User Created* Auth Hook.
- **Timezone boundaries:** `This Week` leaderboard starts Monday `00:00` in the caller's timezone offset (default `Asia/Tehran` / `UTC+03:30`); rank-overtake alerts also evaluate on `UTC+03:30`.
- **Pulse Check scope:** Stops accidental AFK tabs (90s claim window, 240m Stopwatch cap, lazy sweep on `get_leaderboard` / session start). It is not proctoring against a determined cheater.
- **Invite code rules:** `4–64` characters, uppercase/trimmed, with **no internal whitespace** (enforced in both SQL and Zod to match the single-input cipher control).
- **Pre-signup username enumeration:** Direct `supabase.auth.signUp()` checks the invite code in a Postgres trigger after GoTrue's pre-trigger username check. Deploy [`supabase/functions/signup/index.ts`](supabase/functions/signup/index.ts) with `VITE_USE_SIGNUP_FUNCTION=true` to check the invite code before user creation.
- **Avatar bucket & URL pinning:** Public object URLs remain readable directly so `128×128` dithered portraits load without signed-URL churn, while `storage.objects` SELECT is restricted to each authenticated owner (`auth.uid()`) so `anon` cannot list bucket contents. Uploads use deterministic `<uid>/avatar.png` or `<uid>/avatar.webp` paths (`upsert: true`, `<= 50 KB`), and `profiles.avatar_url` is pinned server-side to `private.app_config.supabase_origin` (plus client-side URL sanitization and `referrerPolicy="no-referrer"`).
- **CSP wildcard in `vercel.json`:** `img-src` and `connect-src` allow `https://*.supabase.co` (and `wss://*.supabase.co`) so forks deploy out of the box. Self-hosters should replace `*.supabase.co` with `<YOUR_PROJECT_REF>.supabase.co`. `style-src` keeps `'unsafe-inline'` for React inline style props, while `script-src` is strictly `'self'` (theme boot runs from `public/theme-init.js`).
- **Crawler policy:** [`public/robots.txt`](public/robots.txt) blocks **Anthropic crawlers only** (`ClaudeBot`, `Claude-Web`, `Claude-User`, `Claude-SearchBot`, `anthropic-ai`), not general search engines.
- **Realtime scope:** `active_sessions` is not published to `supabase_realtime`; live group presence uses `get_group_active_sessions()` polling (`20s` while visible) plus debounced refreshes on session-lifecycle incidents.
- **Client-side notifications:** Inactivity warnings and custom Notification Studio rules evaluate while the app is open (no Web Push service worker or cron Edge Functions).
- **Rolling lobby ticker:** `get_lobby_ticker().tonight_minutes` sums verified minutes from the last **24 hours** so the login counter doesn't drop to zero at midnight.

---

## Contributing

Contributions are welcome! Please read:
- [`CONTRIBUTING.md`](CONTRIBUTING.md) for local setup, RTL/Supabase conventions, and PR guidelines
- [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) for community expectations
- [`SECURITY.md`](SECURITY.md) to report vulnerabilities privately

---

## License

This project is licensed under the **MIT + NO CLAUDE License (`MITNC-1.0` / `LicenseRef-MITNC-1.0`)** — see [`LICENSE`](LICENSE).

> **Note:** Because Section 2 of `MITNC-1.0` excludes Anthropic, PBC (its affiliates, personnel acting on its behalf, crawlers, training/evaluation pipelines, products, and models), `MITNC-1.0` is a **source-available** license rather than an OSI-approved Open Source license. Everyone else is free to use, modify, redistribute, and sell the work under MIT-style terms (subject to the notice and flow-down clause).
