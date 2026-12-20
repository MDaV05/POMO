# Contributing to POMO

Thanks for helping improve POMO! This guide covers local setup, architecture conventions, and how to submit clean pull requests.

> **License notice:** POMO is distributed under the **MIT + NO CLAUDE License (`MITNC-1.0` / `LicenseRef-MITNC-1.0`)** — see [`LICENSE`](LICENSE). It is a **source-available** license (not OSI Open Source because of Section 2's exclusion of Anthropic, PBC). By contributing, you agree your contributions are licensed under `MITNC-1.0`.

---

## Local Setup

1. **Fork and clone** the repository:
   ```bash
   git clone https://github.com/<your-username>/POMO.git
   cd POMO
   npm install
   ```

2. **Create a Supabase dev project** (free tier works):
   - In **Authentication → Providers → Email**, disable **Confirm email** if using direct client signup (POMO maps usernames to `username@users.pomo.club` and does not send emails). If you deploy the optional `supabase/functions/signup` Edge Function (`supabase functions deploy signup --no-verify-jwt` + `VITE_USE_SIGNUP_FUNCTION=true`), *Confirm email* can stay ON or OFF.
   - Run [`supabase/schema.sql`](supabase/schema.sql) in the SQL Editor.
   - Optionally run [`supabase/seed.sql`](supabase/seed.sql) to insert example default lessons and subjects.
   - Insert row `id = 1` into `private.app_config` with **both** `invite_code_hash` (`4–64` chars, **no spaces**) and `supabase_origin` (`https://YOUR_PROJECT_REF.supabase.co`) — `schema.sql` leaves it empty and fails closed. See [`README.md`](README.md#1-supabase-setup-one-time).
   - When upgrading an existing dev database, run [`supabase/patches/hardening_launch.sql`](supabase/patches/hardening_launch.sql) first (if not already applied), then [`supabase/patches/security_audit_r1.sql`](supabase/patches/security_audit_r1.sql) (do **not** run superseded `calendar_fixes.sql` or `non_calendar_fixes.sql`, which now raise an exception).

3. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (never use a `service_role` key in the frontend). Optionally set `VITE_USE_SIGNUP_FUNCTION=true` after deploying `supabase/functions/signup`.

4. **Start the dev server:**
   ```bash
   npm run dev
   ```

---

## Project Structure

```text
src/
├── components/
│   ├── admin/          # Admin panel (default lessons, subjects, invite code rotation)
│   ├── auth/           # MidnightCheckpoint login & invite-gated signup
│   ├── calendar/       # Shared/private study blocks & day composer
│   ├── desk/           # Main focus studio page & side panel drawer
│   ├── layout/         # AppShell, ErrorBoundary, PomoLogo
│   ├── lessons/        # Exam countdown strip, lessons & subject progress rows
│   ├── notifications/  # Notification Studio rules, quiet hours & templates
│   ├── profile/        # Profile settings, dithered avatar upload & telemetry
│   ├── social/         # Leaderboard, friend drawer, incident feed & browser alerts
│   └── timer/          # Pomodoro/Stopwatch core, Pulse Check, ambient mixer, timeline
├── contexts/           # AuthContext, SettingsContext, StudyLiveContext
├── lib/                # Pure helpers (i18n, dates, timerEngine, calendar, dither, validation, supabase, roastEngine, ambientAudio, timeAtmosphere, notificationPrefs)
├── tests/              # Vitest + jsdom unit tests
└── types/              # Typed Supabase schema definitions
public/
└── theme-init.js       # External synchronous boot script (required for script-src 'self' CSP)
supabase/
├── functions/signup/   # Optional anti-enumeration signup Edge Function
├── schema.sql          # Full idempotent Postgres schema, RLS, triggers, RPCs & storage
├── seed.sql            # Example default lessons & subjects (idempotent)
├── patches/            # security_audit_r1.sql (current) + superseded historical patches
└── update_real_exams_1405.sql # Reference migration for replacing placeholder rows
```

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
3. Update docs (`README.md`, `PRODUCT.md`, `DESIGN.md`) if behavior or setup changes.
4. Open a PR using the template and explain what you tested (and anything left unverified).
