# POMO — Project Spec & Agent Handoff

## 1. Overview
**POMO** is a Persian-only, 3-scene **Atmospheric Focus Studio** (`dusk` / `starlit` / `noir`) late-night study hub for a small group of friends preparing for university exams (`OS-1`, `OS-2`, `OS-3`, `SA`, `AI`, `LD`, plus custom private/shared lessons).

- **Repo:** local checkout (`POMO`)
- **Stack:** React 19, Vite 6, TypeScript, Tailwind v4 (`@tailwindcss/vite`), React Router 7, `@supabase/supabase-js`, `lucide-react`, `date-fns`, `date-fns-jalali`, `zod`, Vitest (`jsdom`).
- **Deploy target:** Vercel (`vercel.json` has SPA rewrite `/(.*) -> /index.html`, `Strict-Transport-Security`, and `Content-Security-Policy` with `script-src 'self'` via `public/theme-init.js`); `public/manifest.webmanifest` (no service worker).
- **Local dev server:** `npm run dev -- --port 5173 --strictPort`

---

## 2. Git State & Branches (Historical Snapshot)
- `master` → `bba90c3` (pre-OSS baseline; history rewrite pending before public flip)
- `feat/pomo-v1` → `9267a5d` (earlier *Nocturne Desk + Constellation* v1 build)
- `feat/split-job-ui` → `d2e2206` (earlier monochrome Split-Job Hybrid UI branch)
- `feat/atmospheric-focus-studio` → `24fef01` (atmospheric studio + launch hardening)
- **`feat/oss-security-hardening`** → Round-1 security hardening, docs, CI, CSP, and tests.

### Historical Implementation Notes (Already Committed)
1. **Persian-only plain-tone overhaul + Focus Core rebuild + polish fixes:**
   - Hardcoded `lang="fa" dir="rtl"`, removed English & `EN/FA` toggles, replaced roleplay copy with plain everyday Persian in `src/lib/i18n.ts`.
   - Fixed `FriendProfileDrawer.tsx` closed-`<dialog>` overlay (`flex` → `open:flex open:flex-col`).
   - Deleted `OscilloscopeWaveform.tsx` & `AwakeSignalStrip.tsx`, added `NightShiftTimeline.tsx`, collapsed `AmbientAudioBar.tsx` into a corner popover, rebuilt `FocusTimerPanel.tsx` (flush-left `Anton` timer, 48-tick notched ruler, compact `#edeae0` CTA).
   - Polish & bug-fix pass: removed `mt-auto` void (`FocusTimerPanel.tsx`), stacked compact exam rows (`ExamCountdownStrip.tsx`), removed `.ink-flip` focus trap on audio button (`AmbientAudioBar.tsx`), `.stamp-inverted` unlayered hover/focus fix (`src/index.css` + `ExamCountdownStrip.tsx`), removed `opacity-65` and double `border-b` seam (`ExamCountdownStrip.tsx`), Persian countdown/duration labels (`src/lib/dates.ts`), `MidnightCheckpoint.tsx` Persian counters / single mobile lock stamp / clickable redacted rows / balanced desktop footer, `isolateBidiIfLatin` in roast template helpers (`src/lib/i18n.ts`, `src/lib/roastEngine.ts`), `dir="rtl"` previews + safe numeric drafts + token length guard (`NotificationTriggerCard.tsx`, `CustomRuleEditorCard.tsx`), per-`userId` roast storage keys, stale `user.id` guards + `roastReadyUserId` gated on `refreshNotificationPrefs()` + live `lastMySessionAt` refresh (`StudyLiveContext.tsx`), request sequence guard (`LeaderboardView.tsx`), Persian validation/error copy & `INVITE_CODE_MAX_LENGTH = 64` (`src/lib/validation.ts`, `src/lib/supabase.ts`, `src/contexts/AuthContext.tsx`, `src/components/auth/MidnightCheckpoint.tsx`, `src/components/admin/AdminPanelPage.tsx`), and `React.lazy` route splitting (`src/App.tsx`).
2. **Externally added uncommitted files (calendar, notifications, roast engine, real exams, SQL patch):**
   - `src/components/calendar/` (`CalendarPage.tsx`, `CalendarEventCard.tsx`, `CalendarEventModal.tsx`, `UpcomingTaskStrip.tsx`, `calendarErrors.ts`)
   - `src/components/notifications/` (`NotificationStudioPage.tsx`, `NotificationTriggerCard.tsx`, `CustomRuleEditorCard.tsx`)
   - `src/components/social/BrowserNotificationToggle.tsx`
   - `src/lib/calendar.ts`, `src/lib/notificationPrefs.ts`, `src/lib/roastEngine.ts`
   - `src/tests/calendar.test.ts`, `src/tests/notificationPrefs.test.ts`, `src/tests/roastEngine.test.ts`
   - `supabase/patches/non_calendar_fixes.sql` (historical patch — now superseded by `security_audit_r1.sql` and raises an exception if executed)
   - `supabase/update_real_exams_1405.sql` (sibling real exam seed update)
   - Related expansions in `supabase/schema.sql`, `supabase/seed.sql`, `src/types/database.ts`, `src/lib/i18n.ts`, `src/lib/validation.ts`, `src/contexts/StudyLiveContext.tsx`.

---

## 3. Locked Product Decisions
- **Language & Direction:** Exclusively **Persian (`<html lang="fa" dir="rtl">`)**. English UI and `EN/FA` toggle are removed. User-entered lesson/subject titles use a single field with `dir="auto"`; clocks, timers, usernames, and course codes (`OS`, `SA`, `AI`, `LD`) stay `dir="ltr"`.
- **Copy Tone (Strict + Opt-In Exception):** Plain, direct everyday Persian across all default UI, validation, and error copy — **no sci-fi, military, or casefile roleplay jargon** (explicitly rejected by user). All UI copy lives in `src/lib/i18n.ts` (single exported `t: TranslationDict`) so the user can edit wording in one place. Never reintroduce `OSC-01`, `RX //`, `1.0HZ`, `مأمور`, `فرماندهی`, `مخابره`, `ضرب‌الاجل`, `ایستگاه نیمه‌شب`, etc.
  - **Documented exception (`unhinged` / «تند» hostility mode):** The opt-in `unhinged` tone intentionally contains harsh/profane friend-group roast wording (`src/lib/i18n.ts`), separate from the plain UI baseline.
- **Auth:** Username + password + **signup-only invite code** (`4–64` chars, no internal whitespace, mapped internally to `${username}@users.pomo.club`, never emailed). Direct client signup requires email confirmation OFF; optional `supabase/functions/signup` Edge Function (`VITE_USE_SIGNUP_FUNCTION=true`) closes GoTrue pre-trigger username enumeration and works with email confirmation ON or OFF. No self-service email password reset (admin resets passwords via Supabase dashboard). Admin account: configured via `profiles.is_admin = true`.
- **Lessons & Ownership (Hybrid):**
  - 6 real 1405 default shared lessons (`OS-1`, `OS-2` [tentative: 21 or 27 Dey 1405, anchored at 21 Dey], `OS-3`, `SA`, `AI`, `LD`) seeded with the 8 confirmed OS subjects in `supabase/seed.sql` / `supabase/update_real_exams_1405.sql` (`Secondary Storage` unassigned; `SA`/`AI`/`LD` start with 0 subjects; editable via Admin panel).
  - Custom lessons are private by default with an optional **Share with group** toggle.
  - Per-user page progress bar (`0..total_pages`, Persian/Arabic digit normalization), completion checkbox, and auto-pace hint (`pages/day`).
  - Dual Jalali (default) / Gregorian exam date-time pickers in `LessonEditorModal` and `AdminPanelPage`.
- **Timer & Anti-AFK:**
  - Flexible Pomodoro presets (`25/5`, `50/10`, `45/15`, custom `1–180m`) + open Stopwatch (`240m` hard cap, inline 2-step confirmation at `>= 120m`), optional lesson (`عمومی`).
  - Persists across tab refresh/switching via server timestamps + `localStorage`.
  - Post-session **Pulse Check**: `90s` claim window at `00:00` with a 3-char code (32-char unambiguous alphabet excluding `0/O/1/I`) isolated in `private.session_pulses`. Zero mid-session **Pulse Check** interruptions; missed checks record `signal_lost` (`0m`) and increment `afk_count`. (In-app/browser roast & custom reminder alerts are controlled separately via user-toggleable `suppressWhileStudying`, defaulting to `true`.)
  - `start_study_session()` (in `schema.sql` & `supabase/patches/security_audit_r1.sql`) settles due/pulse-open Pomodoros inside grace windows (and overdue stopwatches) as `signal_lost` before deletion and derives `started_local_hour` server-side (`Asia/Tehran` timezone hardening); launch hardening also adds an early-stop/stopwatch pulse guard and masked `get_group_active_sessions`.
- **Calendar & Notification Studio:**
  - `/calendar` shared/private study blocks with participant join/leave, `[starts_at - 15m, ends_at)` start window, and focus-session linking.
  - `/notifications` private per-user `user_notification_prefs` (quiet hours, `suppressWhileStudying`, per-trigger cooldown/threshold/custom message pools, scheduled custom rules, optional browser `Notification` API toggle). Local cooldown & browser-notification keys are scoped per `userId`.
- **Social & Profiles:**
  - Leaderboard (`Today` / `Week` / `All-Time` + lesson filter + expandable subject breakdown, sequence-guarded against rapid filter races).
  - Incident Feed with 3-mode Hostility Dial (`آرام` / `کنایه‌دار` / `تند`) + alerts mute toggle.
  - Client-side `<canvas>` `128×128` Bayer-dithered monochrome avatars (`<= 50 KB` deterministic `avatar.png`/`avatar.webp` with `upsert: true`); `profiles.avatar_url` is pinned server-side to `private.app_config.supabase_origin` (and checked client-side via `sanitizeAvatarUrl` + `referrerPolicy="no-referrer"`).
  - Profile telemetry: Graveyard Ratio (`00:00–05:00`), night titles, 24h activity strip, streak days, caught-AFK counter.
  - Web Audio API ambient desk mixer (rain, brown noise, vinyl crackle, chime — zero external audio files).

---

## 4. Design System ("Atmospheric Focus Studio" — 3 Night Scenes)
- **Scenes & Canvas Tokens (`src/index.css`, zero-flash boot script in `public/theme-init.js` loaded by `index.html` reading `pomo_scene_v1`):**
  - `dusk` (default): `--bg-canvas: #120e10`, `--ink-primary: #f3ece1`, `--ink-muted: #a89d92`, `--accent: #e5b567`
  - `starlit`: `--bg-canvas: #0b0e18`, `--ink-primary: #eef1f8`, `--ink-muted: #96a0b8`, `--accent: #a79cf7`
  - `noir`: `--bg-canvas: #0a0a0c`, `--ink-primary: #edeae0`, `--ink-muted: #94918b`, `--accent: #edeae0`
- **Removed features/elements (do NOT reintroduce):** Daylight ("Paper Desk") mode, `ConstellationSky.tsx`, `DeskLampLayer.tsx`, preview clock, cursor lamp, circular rotary dial, sonar radar, `OscilloscopeWaveform.tsx`, `AwakeSignalStrip.tsx`, duplicate `BLOCK PROGRESS` bar, permanent full-width `AmbientAudioBar`, `@fontsource/anton` (uninstalled; zero hits in `src/`).
- **Textures & Micro-interactions:**
  - Soft radii (`--radius-sm/md/lg/pill`), ambient scene glows & subtle grain (`.overlay-grain`), translucent elevated `<dialog>` surfaces, `.stamp` badges (RTL, `letter-spacing: 0`), softened `.redacted-bar`, and softly toned `.avatar-noir` (`grayscale(20%) contrast(1.06)`).
- **Fonts (self-hosted `@fontsource/*`):**
  - `IBM Plex Mono` (`400–700`) — LTR timers, data, codes, `tabular-nums`.
  - `Vazirmatn` (`400–700`) — all Persian body/UI/headings (`line-height: 1.3` on RTL display headings, `letter-spacing: 0` on Persian text).
- **Focus Core Layout:**
  - Top bar: `تمرکز` + status stamp (start); Lights Out toggle + compact `صدا` popover trigger (`AmbientAudioBar`, closes on outside click/`Escape`, uses focus outline instead of `.ink-flip`) (end).
  - Centered `IBM Plex Mono` timer (`dir="ltr"`), scene-accent primary button, and subtle progress ring/controls.
  - Secondary controls wrapped in `.lights-out-control` (`opacity: 0.20` in Lights Out, restores on hover/focus-within).
  - `NightShiftTimeline.tsx` («شیفت شب») directly below Focus Core controls (real verified `study_sessions` + live `active_sessions`).
- **Responsive Grid (`src/components/desk/DeskPage.tsx`):**
  - `>= 1024px` (`lg:`): collapsible 2-col layout (`minmax(0,1fr)` sticky Focus Core | `300px` tabbed rail: `درس‌ها | رده‌بندی | گزارش‌ها`, persisted in `localStorage`).
  - `< 1024px`: Focus Core full-width on top, `md:grid-cols-2` (`768–1023px`) or stacked single column (`390px` mobile).
- **Lessons:** Lesson code is optional (0–8 chars when set); the lesson form seeds state only when the modal opens/switches lesson, so live polling and Realtime re-renders never reset typed fields.
- **Strict Logical CSS:** Zero physical `ml-/mr-/pl-/pr-/left-/right-/text-left/text-right/border-l/border-r` classes across `src/`.

---

## 5. Architecture & Key Files
- `src/index.css` — 3-scene Atmospheric Focus Studio tokens (`dusk` / `starlit` / `noir`), grain & ambient glow layers, `.stamp`, `.stamp-inverted`, `.redacted-bar`, softened `.avatar-noir`, Lights Out rules, rounded range inputs.
- `src/App.tsx` — `React.lazy` + `Suspense` route splitting for standalone secondary routes (`/calendar`, `/notifications`, `/profile`, `/admin`). `DeskPage`, `MidnightCheckpoint`, and the desk-rail views (`LessonsView`, `LeaderboardView`, `IncidentFeed`) stay static to avoid Vite mixed static/dynamic import warnings.
- `src/types/database.ts` — Typed Supabase schema using `export type` aliases (required by `@supabase/postgrest-js` `Record<string, unknown>` constraint).
- `src/lib/` — `supabase.ts`, `i18n.ts` (single Persian dictionary + `isolateBidiIfLatin` + `formatIncidentCopy` + `buildRoastTemplateVars`), `dates.ts` (Persian countdown/duration helpers + Jalali/Gregorian conversion), `timerEngine.ts`, `dither.ts`, `ambientAudio.ts`, `timeAtmosphere.ts`, `validation.ts` (`INVITE_CODE_MAX_LENGTH = 64`), `calendar.ts`, `notificationPrefs.ts`, `roastEngine.ts` (per-`userId` storage keys).
- `src/contexts/` — `SettingsContext.tsx` (`{ t, scene, setScene, lightsOut, setLightsOut, toggleLightsOut, ambientEngine, ambientState, setAmbientChannel, setAmbientMasterVolume, toggleAmbientMuted, now }`), `AuthContext.tsx` (exposes `profileError`), `StudyLiveContext.tsx` (Realtime subscriptions, stale `user.id` guards, `roastReadyUserId` gated on `refreshNotificationPrefs()`, live `lastMySessionAt` refresh, `upsertSubjectProgress`, calendar & notification prefs methods).
- `src/components/layout/` — `AppShell.tsx`, `ErrorBoundary.tsx`, `PomoLogo.tsx`.
- `src/components/auth/` — `MidnightCheckpoint.tsx` (single-real-`<input>` `SegmentedCipherInput`, aggregate `get_lobby_ticker()`, clickable `.redacted-bar` rows).
- `src/components/desk/` — `DeskPage.tsx`.
- `src/components/timer/` — `FocusTimerPanel.tsx`, `PulseCheckModal.tsx`, `AmbientAudioBar.tsx`, `NightShiftTimeline.tsx`.
- `src/components/lessons/` — `ExamCountdownStrip.tsx`, `LessonsView.tsx`, `LessonCard.tsx`, `SubjectRow.tsx`, `LessonEditorModal.tsx`.
- `src/components/calendar/` — `CalendarPage.tsx`, `CalendarDayComposer.tsx`, `CalendarEventCard.tsx`, `CalendarEventModal.tsx`, `CalendarPickers.tsx`, `UpcomingTaskStrip.tsx`, `calendarErrors.ts`.
- `src/components/notifications/` — `NotificationStudioPage.tsx`, `NotificationTriggerCard.tsx`, `CustomRuleEditorCard.tsx`.
- `src/components/social/` — `LeaderboardView.tsx`, `IncidentFeed.tsx`, `FriendProfileDrawer.tsx`, `BrowserNotificationToggle.tsx`.
- `src/components/profile/` — `ProfileSettingsPage.tsx`.
- `src/components/admin/` — `AdminPanelPage.tsx`.
- `public/` — `favicon.svg`, `manifest.webmanifest`, `robots.txt` (Anthropic crawlers only), `theme-init.js`.
- `supabase/` — `schema.sql`, `seed.sql`, `functions/signup/index.ts`, `patches/security_audit_r1.sql` (current forward-only patch; `calendar_fixes.sql`, `non_calendar_fixes.sql`, and `hardening_launch.sql` are superseded), `update_real_exams_1405.sql`.

---

## 6. Live Supabase Backend Facts
- **Project:** Your Supabase project (Postgres 17, region of your choice).
- **URL:** `https://<YOUR_PROJECT_REF>.supabase.co`
- **Local `.env`:** Gitignored; holds `VITE_SUPABASE_URL` and public `VITE_SUPABASE_ANON_KEY` (never `service_role`).
- **Auth settings:** Email provider **ON**, Allow new users to sign up **ON**, Confirm email **OFF**.
- **Applied & verified live:**
  - `private.app_config` (starts **empty / fails closed** — no seeded invite code; stores SHA-256 `invite_code_hash` + `supabase_origin`) & `private.session_pulses` (RLS on, zero policies, not exposed via PostgREST).
  - Public tables: `profiles` (`is_admin = true` admin user), `lessons` (6 real 1405 default in `seed.sql` / `update_real_exams_1405.sql`), `subjects` (8 confirmed OS in `seed.sql`), `subject_progress`, `active_sessions` (no `pulse_code`), `study_sessions`, `incidents`.
  - Triggers: `trg_pomo_validate_signup` (`BEFORE INSERT ON auth.users`), `trg_pomo_strip_invite_on_update` (`BEFORE UPDATE OF raw_user_meta_data ON auth.users`), `trg_pomo_create_profile`, `trg_profiles_protect_columns`, `trg_subject_progress_clamp`, `trg_subject_progress_incident`.
  - RPCs: `get_lobby_ticker`, `is_admin`, `start_study_session`, `request_pulse_check`, `claim_pomodoro_session`, `fail_pulse_check`, `stop_study_session`, `get_leaderboard`, `get_profile_telemetry`, `admin_rotate_invite_code`, `get_group_active_sessions`, `verify_signup_invite_code` (`service_role` only).
  - Realtime publication: `{incidents, calendar_events, calendar_event_participants, user_notification_prefs}`. `active_sessions` is **explicitly excluded** for privacy (refreshed via `get_group_active_sessions()` polling + debounced lifecycle incident events).
  - Storage: `avatars` bucket (`51200` B limit, `image/png|webp`, owner-only `storage.objects` SELECT, insert/update restricted to deterministic `<auth.uid()>/avatar.(png|webp)`, delete scoped to `auth.uid()::text` folder).

---

## 7. Known Gotchas (Do Not Regress)
1. **Closed `<dialog>` CSS specificity:** Never place bare `flex` / display utilities directly on `<dialog>` — it overrides UA `dialog:not([open]) { display: none }`. Use `open:flex open:flex-col` + inner flex wrapper.
2. **`SegmentedCipherInput`:** Single real transparent `<input>` overlaid on 8 visual boxes (avoids focus-jump overwrite races on fast typing).
3. **RLS silent 0-row mutations:** Always chain `.select('id')` on `.update()` / `.delete()` and throw loudly when `data.length === 0`. Admin UI filters strictly to `is_default === true`.
4. **`src/types/database.ts`:** Keep row/insert/update/arg types as `export type` aliases (not `interface`).
5. **RTL bidi:** Use `dir="rtl"` (NOT `dir="auto"`) on Persian sentence templates containing interpolated Latin names, plus `\u2066...\u2069` LRI isolates.
6. **`session && !profile`:** `AuthContext` exposes `profileError`; `App.tsx` renders `ProfileLoadErrorScreen` with Retry / Sign Out rather than redirecting to login.
7. **Invite code strip:** GoTrue writes `raw_user_meta_data` via a follow-up `UPDATE` after `INSERT`, so `trg_pomo_strip_invite_on_update` is required to keep plaintext invite codes out of `auth.users`.
8. **Undefined token:** Always use `bg-desk-surface` (not `bg-desk-cell`).

---

## 8. Latest Verification & Open Issues
- **Checks passing:** `npm run typecheck`, `npm run test` (Vitest + jsdom unit tests), `npm run build` (split chunks: `CalendarPage`, `NotificationStudioPage`, `AdminPanelPage`, `ProfileSettingsPage`; main `index` chunk `~830 kB`, above Vite's `500 kB` advisory because `DeskPage` eagerly imports `LessonsView`, `LeaderboardView`, and `IncidentFeed`).
- **Known technical debt & follow-ups:**
  1. **Fresh Supabase setup:** Run `supabase/schema.sql` and optionally `supabase/seed.sql` in the SQL Editor, then insert row `id = 1` in `private.app_config` (`invite_code_hash` with no spaces + `supabase_origin`). For existing live deployments, run `supabase/patches/security_audit_r1.sql` (`calendar_fixes.sql` and `non_calendar_fixes.sql` are superseded and raise an exception if executed).
  2. **UI checks to re-verify on real browsers:** `.stamp-inverted` hover/focus flip, top roast banner clearance in `AppShell.tsx`, mobile `MidnightCheckpoint`, `dir="rtl"` roast previews, and `شیفت شب` bottom-edge framing at `1440×900`.
  3. **Deferred tech debt:** Main JS chunk `~830 kB` (`> 500 kB` Vite warning), `zod <4.6.6` advisory (small form inputs only), `vitest`/`tinypool` dev-only advisories, `supabase/schema.sql` `UTC+03:30` rank-overtake boundary vs browser tz, `auth_rls_initplan` Supabase advisor warnings (`auth.uid()` → `(select auth.uid())`), English `'Not authenticated.'` fallback strings in `StudyLiveContext.tsx` calendar methods, and CSP `*.supabase.co` wildcard in `vercel.json` (self-hosters can narrow to `<ref>.supabase.co`).
