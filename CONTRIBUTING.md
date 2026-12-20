# Contributing to POMO

Thanks for helping improve POMO! This guide covers architecture, local setup, self-hosting, engineering conventions, and how to submit clean pull requests.

> **License notice:** POMO is distributed under the **MIT + NO CLAUDE License (`MITNC-1.0` / `LicenseRef-MITNC-1.0`)** — see [`LICENSE`](LICENSE). It is a **source-available** license (not OSI Open Source because of Section 2's exclusion of Anthropic, PBC). By contributing, you agree your contributions are licensed under `MITNC-1.0`.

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

## Local Setup & Self-Hosting

### 1. Supabase Setup (One-Time)

1. **Create a Supabase project** at [supabase.com](https://supabase.com) (free tier works with no credit card).
2. **Configure email confirmation:**
   - **Direct client signup (default):** In **Authentication → Providers → Email**, turn **OFF** *Confirm email* and save (required for username-based signup without SMTP; POMO maps usernames to `username@users.pomo.club` and does not send emails).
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

### 2. Run Locally

1. **Fork and clone** the repository:
   ```bash
   git clone https://github.com/<your-username>/POMO.git
   cd POMO
   npm install
   cp .env.example .env
   ```

2. **Fill in `.env`** from **Supabase → Project Settings → API**:

   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
   # Optional: set to true after deploying supabase/functions/signup
   # VITE_USE_SIGNUP_FUNCTION=false
   ```

   *(Never commit `.env`, and never put `service_role` keys in any `VITE_*` variable.)*

3. **Start the dev server:**
   ```bash
   npm run dev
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
│   ├── components/           # Feature modules
│   │   ├── admin/            # Admin panel (default lessons, subjects, invite code rotation)
│   │   ├── auth/             # MidnightCheckpoint login & invite-gated signup
│   │   ├── calendar/         # Shared/private study blocks & day composer
│   │   ├── desk/             # Main focus studio page & side panel drawer
│   │   ├── layout/           # AppShell, ErrorBoundary, PomoLogo
│   │   ├── lessons/          # Exam countdown strip, lessons & subject progress rows
│   │   ├── notifications/    # Notification Studio rules, quiet hours & templates
│   │   ├── profile/          # Profile settings, dithered avatar upload & telemetry
│   │   ├── social/           # Leaderboard, friend drawer, incident feed & browser alerts
│   │   └── timer/            # Pomodoro/Stopwatch core, Pulse Check, ambient mixer, timeline
│   ├── contexts/             # AuthContext, SettingsContext, StudyLiveContext
│   ├── lib/                  # Pure helpers (i18n, dates, timerEngine, calendar, dither, validation, supabase, roastEngine, ambientAudio, timeAtmosphere, notificationPrefs)
│   ├── tests/                # Vitest + jsdom unit tests
│   └── types/                # Typed Supabase schema definitions
├── supabase/
│   ├── functions/signup/     # Optional anti-enumeration signup Edge Function
│   ├── schema.sql            # Full idempotent schema, RLS, triggers, RPCs & storage
│   ├── seed.sql              # Optional default lessons & subjects (idempotent)
│   ├── patches/              # security_audit_r1.sql + optional_lesson_code.sql (current) + superseded historical patches
│   └── update_real_exams_1405.sql # Example migration from placeholder rows
├── DESIGN.md                 # Visual system & 3-scene tokens
├── PRODUCT.md                # Product goals, constraints & non-goals
└── spec.md                   # Engineering notes & known gotchas
```

`public/theme-init.js` is an external synchronous boot script required for the `script-src 'self'` CSP.

---

## Engineering Conventions

- **Persian-only RTL (`<html lang="fa" dir="rtl">`):**
  - Keep all UI strings centralized in [`src/lib/i18n.ts`](src/lib/i18n.ts) using plain, everyday Persian (no sci-fi/military roleplay).
  - Exception: the opt-in `unhinged` («تند») hostility mode intentionally uses harsh/profane roast copy.
  - Keep clocks, timers, usernames, and course codes `dir="ltr"`. Use `\u2066...\u2069` LRI isolates when interpolating Latin text into Persian sentences.
  - User-entered titles use `dir="auto"`.
- **No silent RLS failures:**
  - Always chain `.select('id')` on Supabase `.update()` / `.delete()` mutations and throw loudly when `data.length === 0`.
  - Never add mock fallbacks or empty `catch` blocks that hide backend errors.
- **Database & security conventions:**
  - Keep [`supabase/schema.sql`](supabase/schema.sql) idempotent for fresh projects and put forward-only upgrades in `supabase/patches/`.
  - Put mutations for `active_sessions`, `study_sessions`, and `incidents` behind `SECURITY DEFINER` RPCs with explicit `search_path`.
  - Keep invite codes free of internal whitespace (`4–64` chars), strip Unicode bidi controls on user-entered text, sanitize avatar URLs with `sanitizeAvatarUrl()` + `referrerPolicy="no-referrer"`, and never add inline `<script>` tags to `index.html` (CSP enforces `script-src 'self'`).
  - Update [`src/types/database.ts`](src/types/database.ts) using `export type` aliases (not `interface`).
- **UI & design system:**
  - Check [`DESIGN.md`](DESIGN.md) and [`PRODUCT.md`](PRODUCT.md) before changing tokens or scenes (`dusk`, `starlit`, `noir`).
  - For `<dialog>` elements, avoid bare `flex` utilities (use `open:flex open:flex-col` so closed dialogs stay hidden).

---

## Verification Before Opening a PR

Run all three checks locally (the same checks CI enforces):

```bash
npm run typecheck
npm run test
npm run build
```

For UI changes, include before/after screenshots covering at least desktop (`1440×900` or similar) and mobile (`390px`), and verify RTL alignment and all three scenes when touching theme tokens.

---

## Pull Request Process

1. Create a feature branch from `master`.
2. Keep changes focused and well-scoped; avoid unrelated refactors.
3. Update docs (`README.md`, `CONTRIBUTING.md`, `PRODUCT.md`, `DESIGN.md`, `spec.md`) if behavior or setup changes.
4. Open a PR using the template and explain what you tested (and anything left unverified).
