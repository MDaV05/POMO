> [!IMPORTANT]
> **🧪 Testers only (early preview):** POMO is currently for invited testers. The live build is deployed on Vercel at **[pomo-mocha.vercel.app](https://pomo-mocha.vercel.app)** and may contain bugs or breaking changes.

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

## Development & Self-Hosting

Setup, local development, Vercel deployment, architecture, and project structure live in [`CONTRIBUTING.md`](CONTRIBUTING.md).

---

## Known Caveats & Free-Tier Limits

- **Supabase free-tier pause:** Inactive free projects pause after **7 consecutive days of zero traffic**; resume manually from the Supabase Dashboard.
- **Manual account recovery:** There is no self-service password reset (usernames map internally to `username@users.pomo.club` and are never emailed). Reset passwords in **Supabase → Authentication → Users**. Dashboard-created users without signup metadata are rejected — sign up through the app UI.
- **Invite gate & username enumeration:** The invite check runs in an `auth.users` trigger; deploy the optional [`supabase/functions/signup`](supabase/functions/signup/index.ts) Edge Function to check invite codes before GoTrue's username existence check.
- **Client-side notifications:** Inactivity warnings and Notification Studio rules only run while the app is open (no Web Push service worker or cron).
- **Timezone boundaries:** `This Week` leaderboards start Monday `00:00` in the caller's timezone offset (`Asia/Tehran` / `UTC+03:30` default); rank-overtake alerts evaluate on `UTC+03:30`.
- **Security & design tradeoffs:** See [`SECURITY.md`](SECURITY.md) for the deployment checklist and threat model, and [`spec.md`](spec.md) for the full known-gotchas and technical-debt list (Pulse Check scope, avatar bucket pinning, CSP `*.supabase.co` wildcard, bundle size, dependency advisories).

---

## Contributing

Contributions are welcome! Please read:
- [`CONTRIBUTING.md`](CONTRIBUTING.md) for local setup, self-hosting, conventions, and PR guidelines
- [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) for community expectations
- [`SECURITY.md`](SECURITY.md) to report vulnerabilities privately

---

## License

This project is licensed under the **MIT + NO CLAUDE License (`MITNC-1.0` / `LicenseRef-MITNC-1.0`)** — see [`LICENSE`](LICENSE).

> **Note:** Because Section 2 of `MITNC-1.0` excludes Anthropic, PBC (its affiliates, personnel acting on its behalf, crawlers, training/evaluation pipelines, products, and models), `MITNC-1.0` is a **source-available** license rather than an OSI-approved Open Source license. Everyone else is free to use, modify, redistribute, and sell the work under MIT-style terms (subject to the notice and flow-down clause).
