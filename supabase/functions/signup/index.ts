// =============================================================================
// POMO — Pre-Signup Anti-Enumeration Edge Function (Deno / Supabase Functions)
// =============================================================================
// Validates the invite code via service-role-only RPC
// `public.verify_signup_invite_code(p_code)` BEFORE invoking
// `auth.admin.createUser(...)`, closing the GoTrue pre-trigger email uniqueness
// username-enumeration vector (Security Audit Round 1, Finding #11).
//
// Deploy notes:
//   - Set `ALLOWED_ORIGIN` secret to your exact frontend deployment URL
//     (defaults to `*` if unset; avoid leaving `*` in production):
//       supabase secrets set ALLOWED_ORIGIN=https://your-app.example.com
//   - Deploy (use `--no-verify-jwt` when callers use publishable keys; legacy
//     anon JWTs also work with default JWT verification):
//       supabase functions deploy signup --no-verify-jwt
//   - Enable on the client by setting `VITE_USE_SIGNUP_FUNCTION=true`.
//   - Never logs passwords or invite codes.
// =============================================================================

import { createClient } from 'jsr:@supabase/supabase-js@2';

const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;
const BIDI_CONTROL_RE = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function normalizeDigits(value: string): string {
  return value.replace(/[\u06F0-\u06F9\u0660-\u0669]/g, (ch) => {
    const fa = PERSIAN_DIGITS.indexOf(ch);
    if (fa !== -1) return String(fa);
    const ar = ARABIC_DIGITS.indexOf(ch);
    return ar !== -1 ? String(ar) : ch;
  });
}

function stripBidiControls(value: string): string {
  return value.replace(BIDI_CONTROL_RE, '');
}

function buildCorsHeaders(): Record<string, string> {
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN')?.trim() || '*';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  if (allowedOrigin !== '*') {
    headers['Vary'] = 'Origin';
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function isDuplicateUserError(message: string): boolean {
  const upper = message.toUpperCase();
  return (
    upper.includes('USERNAME_TAKEN') ||
    upper.includes('ALREADY REGISTERED') ||
    upper.includes('ALREADY EXISTS') ||
    upper.includes('EMAIL ALREADY') ||
    upper.includes('DUPLICATE KEY')
  );
}

Deno.serve(async (req: Request): Promise<Response> => {
  const corsHeaders = buildCorsHeaders();

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, corsHeaders);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonResponse({ error: 'INVALID_INPUT' }, 400, corsHeaders);
  }

  if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
    return jsonResponse({ error: 'INVALID_INPUT' }, 400, corsHeaders);
  }

  const payload = rawBody as Record<string, unknown>;
  const rawUsername = payload.username;
  const rawPassword = payload.password;
  const rawDisplayName = payload.display_name;
  const rawInviteCode = payload.invite_code;

  if (
    typeof rawUsername !== 'string' ||
    typeof rawPassword !== 'string' ||
    typeof rawDisplayName !== 'string' ||
    typeof rawInviteCode !== 'string'
  ) {
    return jsonResponse({ error: 'INVALID_INPUT' }, 400, corsHeaders);
  }

  const username = normalizeDigits(rawUsername).trim().toLowerCase();
  const displayName = stripBidiControls(rawDisplayName).trim();
  const inviteCode = normalizeDigits(rawInviteCode).trim().toUpperCase();

  if (
    !USERNAME_REGEX.test(username) ||
    rawPassword.length < 6 ||
    rawPassword.length > 128 ||
    displayName.length < 1 ||
    displayName.length > 40 ||
    inviteCode.length < 4 ||
    inviteCode.length > 64 ||
    /\s/.test(inviteCode)
  ) {
    return jsonResponse({ error: 'INVALID_INPUT' }, 400, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();

  if (!supabaseUrl || !serviceRoleKey) {
    console.error('[signup] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    return jsonResponse({ error: 'SIGNUP_UNAVAILABLE' }, 503, corsHeaders);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  // 1. Verify invite code FIRST (fails uniformly with 403 before touching auth.users).
  const { data: inviteValid, error: verifyError } = await adminClient.rpc(
    'verify_signup_invite_code',
    { p_code: inviteCode },
  );

  if (verifyError) {
    console.error('[signup] Invite verification RPC failed');
    return jsonResponse({ error: 'SIGNUP_UNAVAILABLE' }, 503, corsHeaders);
  }

  if (inviteValid !== true) {
    return jsonResponse({ error: 'INVALID_INVITE_CODE' }, 403, corsHeaders);
  }

  // 2. Invite code verified; create confirmed account with locked Asia/Tehran timezone.
  const { error: createError } = await adminClient.auth.admin.createUser({
    email: `${username}@users.pomo.club`,
    password: rawPassword,
    email_confirm: true,
    user_metadata: {
      username,
      display_name: displayName,
      invite_code: inviteCode,
      timezone: 'Asia/Tehran',
    },
  });

  if (createError) {
    const errMsg = createError.message ?? '';
    const upper = errMsg.toUpperCase();

    if (upper.includes('INVALID_INVITE_CODE')) {
      return jsonResponse({ error: 'INVALID_INVITE_CODE' }, 403, corsHeaders);
    }
    if (isDuplicateUserError(errMsg)) {
      return jsonResponse({ error: 'USERNAME_TAKEN' }, 409, corsHeaders);
    }
    if (upper.includes('INVALID_USERNAME')) {
      return jsonResponse({ error: 'INVALID_INPUT' }, 400, corsHeaders);
    }

    console.error('[signup] createUser failed with status', createError.status ?? 'unknown');
    return jsonResponse({ error: 'SIGNUP_FAILED' }, 500, corsHeaders);
  }

  return jsonResponse({ ok: true }, 201, corsHeaders);
});
