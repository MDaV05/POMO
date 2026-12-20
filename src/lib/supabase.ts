import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

const rawUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

export const isSupabaseConfigured: boolean =
  rawUrl.length > 0 && rawAnonKey.length > 0;

export class SupabaseNotConfiguredError extends Error {
  constructor() {
    super(
      'اتصال سوپابیس تنظیم نشده است. متغیرهای \u2066VITE_SUPABASE_URL\u2069 و \u2066VITE_SUPABASE_ANON_KEY\u2069 را در فایل \u2066.env\u2069 قرار دهید.'
    );
    this.name = 'SupabaseNotConfiguredError';
  }
}

let cachedClient: SupabaseClient<Database> | null = null;

/**
 * Returns the typed Supabase singleton when configured, or `null` when env vars
 * are absent so UI surfaces can render an explicit setup error instead of
 * falling back to mock data.
 */
export function getSupabaseClient(): SupabaseClient<Database> | null {
  if (!isSupabaseConfigured) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient<Database>(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }
  return cachedClient;
}

/**
 * Strict getter for authenticated flows and mutations. Throws loudly when
 * Supabase credentials are missing.
 */
export function requireSupabase(): SupabaseClient<Database> {
  const client = getSupabaseClient();
  if (!client) {
    throw new SupabaseNotConfiguredError();
  }
  return client;
}

/** Maps a normalized POMO username to Supabase Auth's synthetic email format. */
export const SYNTHETIC_EMAIL_DOMAIN = 'users.pomo.club';

export function usernameToSyntheticEmail(username: string): string {
  return `${username.trim().toLowerCase()}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

/** Extracts a readable error message from Supabase/PostgREST/Auth errors. */
export function formatSupabaseError(error: unknown): string {
  if (!error) return 'خطای نامشخص';
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg;
    }
  }
  return 'خطای غیرمنتظره از سمت سرور';
}
