# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in POMO (for example: an RLS bypass, Pulse Check anti-cheat bypass, auth trigger flaw, XSS, or storage policy issue), **please do not open a public GitHub issue.**

Instead:
1. Open a private report via **GitHub → Security → Advisories → Report a vulnerability** on this repository.
2. Include a clear description, affected file(s) or SQL RPC(s), and minimal reproduction steps.
3. Please allow reasonable time to reproduce and patch before public disclosure.

## Supported Versions

Only the latest commit on the default branch (`master`) is actively maintained.

## Deployment Security Checklist

If you self-host POMO, make sure you:
- **Configure `private.app_config` (fails closed):** [`supabase/schema.sql`](supabase/schema.sql) leaves `private.app_config` empty (there is no seeded default invite code). Insert row `id = 1` with **both**:
  - `invite_code_hash` — SHA-256 hex of your uppercase, trimmed invite code (`4–64` chars, **no internal whitespace**), and
  - `supabase_origin` — exact `https://YOUR_PROJECT_REF.supabase.co` origin (required for `profiles.avatar_url` uploads; fails closed with `AVATAR_ORIGIN_NOT_CONFIGURED` if blank).
- **Use the forward-only patches in order for existing deployments:** On older live databases, run [`supabase/patches/hardening_launch.sql`](supabase/patches/hardening_launch.sql) first (if not already applied), then [`supabase/patches/security_audit_r1.sql`](supabase/patches/security_audit_r1.sql) (idempotent; preserves your existing `private.app_config` row and reminds you to set `supabase_origin`), then [`supabase/patches/optional_lesson_code.sql`](supabase/patches/optional_lesson_code.sql) to allow blank lesson codes. Do **not** run superseded `calendar_fixes.sql` or `non_calendar_fixes.sql` (they now raise an exception).
- **Never commit `.env`** or put a Supabase `service_role` key in any `VITE_*` variable (all `VITE_*` values are bundled into client JS). CI rejects tracked `.env*` files other than `.env.example`.
- **Harden signup against username enumeration (recommended):** When using direct client `supabase.auth.signUp()`, keep *Confirm email* OFF with `trg_pomo_validate_signup` + `trg_pomo_strip_invite_on_update`. To close GoTrue's pre-trigger username enumeration (and allow *Confirm email* ON or OFF), deploy [`supabase/functions/signup/index.ts`](supabase/functions/signup/index.ts) with `supabase functions deploy signup --no-verify-jwt`, set the `ALLOWED_ORIGIN` secret to your deployment URL, and set `VITE_USE_SIGNUP_FUNCTION=true`.
- **Verify avatar pinning & Storage policies:** `profiles.avatar_url` is pinned server-side to `private.app_config.supabase_origin`, validated client-side via `sanitizeAvatarUrl()`, and rendered with `referrerPolicy="no-referrer"`. Uploads use deterministic `<uid>/avatar.png` or `<uid>/avatar.webp` paths (`upsert: true`, `<= 50 KB`), and `storage.objects` SELECT is restricted to authenticated owners (`auth.uid()`) so `anon` cannot list bucket contents.
- **Tighten CSP wildcards for production:** [`vercel.json`](vercel.json) sets `Strict-Transport-Security` (`max-age=63072000; includeSubDomains`) and `Content-Security-Policy` with `script-src 'self'` (theme boot runs from [`public/theme-init.js`](public/theme-init.js) instead of an inline script). Narrow `*.supabase.co` in `vercel.json` to `<YOUR_PROJECT_REF>.supabase.co` for your own deployment.

## Known Design Tradeoffs

- **Anti-AFK scope:** Pulse Check stops accidental AFK tabs with a server-enforced 90-second claim window and 240-minute stopwatch cap. It is not tamper-proof proctoring against a determined user.
- **Public avatar object URLs:** Direct public URLs are served from the `avatars` bucket so `128×128` dithered portraits load without signed URL churn; however, `storage.objects` listing (SELECT) is owner-only (no `anon` enumeration), and uploads are capped to deterministic `avatar.png`/`avatar.webp` paths (`<= 50 KB`, `image/png` or `image/webp`) in the caller's `auth.uid()` folder.
- **CSP `style-src 'unsafe-inline'`:** React components use inline `style` attributes for dynamic progress bars and scene swatches; `script-src` remains strictly `'self'`.
- **Realtime presence privacy:** `public.active_sessions` is excluded from `supabase_realtime` so private lesson/event UUIDs are never broadcast; group presence uses the masked `get_group_active_sessions()` RPC.
- **Synthetic auth emails:** Usernames map to `username@users.pomo.club` internally (never emailed). Password resets are performed manually by the admin in Supabase Dashboard.
- **Dependency advisories:** Check `npm audit` periodically when upgrading dependencies (including `zod` and dev-only test tooling).
