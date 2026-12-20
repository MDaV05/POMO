# POMO — Product Context

## What POMO Is
POMO is a **Persian-only (`<html lang="fa" dir="rtl">`)** late-night study hub styled as a **Centered Atmospheric Focus Studio (3 selectable night scenes: `dusk` / `starlit` / `noir`)** with **Jalali (default) & Gregorian** exam dates, built for a small, closed group of university friends preparing for exams together.

## Core Jobs
- Run timestamp-based **Pomodoro** (`25/5`, `50/10`, `45/15`, custom `1–180m`) and open **Stopwatch** sessions (capped at `240m`, inline 2-step confirmation at `>= 120m`) that survive tab refreshes and sleep.
- Verify real focus with a post-session **Pulse Check** (`90s` claim window with a 3-character code; missed or restart-bypassed claims record `signal_lost` and increment `afk_count`).
- Track syllabus progress across **6 shared default 1405 lessons** (`OS-1` Operating System — Exam 1, `OS-2` Operating System — Exam 2 [tentative: 21 or 27 Dey 1405, anchored conservatively at 21 Dey], `OS-3` Operating System — Final, `SA` Software Analysis, `AI` Artificial Intelligence, and `LD` Language Design) seeded with the 8 confirmed OS subjects (`Secondary Storage` unassigned/omitted until confirmed; `SA`/`AI`/`LD` start with 0 subjects), plus private or group-shared custom lessons, inline page counters, completion checkboxes, exam countdown urgency, and auto-pace hints (`pages/day left`).
- Coordinate shared/private study blocks in **Calendar** (`/calendar`) with join/leave, `[starts_at - 15m, ends_at)` start windows, and focus-session linking.
- Customize private reminders and roast templates in **Notification Studio** (`/notifications`), backed by owner-only `public.user_notification_prefs` with quiet hours, `suppressWhileStudying` (default `true`), cooldowns, custom rules, and optional browser `Notification` API alerts.
- Follow group momentum via the live **Night Shift Timeline** («شیفت شب»), ranked **Leaderboard** (`Today` / `Week` / `All-Time` + lesson filter), **Incident Feed** rendered through each viewer's **Hostility Dial** (`آرام` / `کنایه‌دار` / `تند`), and per-friend **Profile Telemetry** (softly toned avatar via `.avatar-noir`, Graveyard Ratio `00:00–05:00`, night title, 24h strip, AFK count).
- Synthesize local desk ambience via Web Audio API (soft rain, brown noise, vinyl crackle, Pulse Check chime) with zero external audio files.

## Auth, Ownership & Privacy
- Closed group access via **username + password + signup-only invite code** (`4–64` chars). Login never asks for the invite code.
- Default lessons and exam timestamps are admin-edited (`is_admin = true`); custom lessons are private by default with an optional **Share with group** toggle.
- `user_notification_prefs` uses owner-only RLS; private calendar events stay visible only to their creator.
- Launch hardening: server-derived `Asia/Tehran` timezone, early-stop/stopwatch pulse guard, and masked `get_group_active_sessions`.
- Static Vite SPA deployed to Vercel (baseline security headers in `vercel.json`, `public/manifest.webmanifest` with no service worker) backed by Supabase (Postgres + Auth + Realtime + Storage).

## Constraints & Non-Goals
- Default UI copy is plain everyday Persian (no sci-fi/military roleplay). Exception: the opt-in **`unhinged` («تند»)** hostility mode intentionally uses harsh/profane roast copy.
- No Web Push service worker / VAPID / cron Edge Functions, synced group Pomodoro rooms, email password reset, chat/DMs, or CSV/JSON export.
- Inactivity alerts (`inactivity_threat`) and custom reminder rules evaluate client-side while the app is open (with `localStorage` cooldowns scoped per `userId`).
