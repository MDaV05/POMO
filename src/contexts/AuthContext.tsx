import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  formatSupabaseError,
  getSupabaseClient,
  isSupabaseConfigured,
  usernameToSyntheticEmail,
} from '@/lib/supabase';
import { normalizeDigits } from '@/lib/dates';
import {
  getBrowserNotifEnabledKey,
  getRoastCooldownsKey,
} from '@/lib/roastEngine';
import { getTimerStorageKey } from '@/lib/timerEngine';
import type { ProfileRow, ProfileUpdate } from '@/types/database';

function clearUserLocalStorage(userId: string | null): void {
  if (!userId) return;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(getTimerStorageKey(userId));
    window.localStorage.removeItem(getRoastCooldownsKey(userId));
    window.localStorage.removeItem(getBrowserNotifEnabledKey(userId));
  } catch {
    // Storage may be unavailable in private browsing or restricted contexts.
  }
}

const SUPABASE_NOT_CONFIGURED_ERROR =
  'اتصال سوپابیس تنظیم نشده است. متغیرهای \u2066VITE_SUPABASE_URL\u2069 و \u2066VITE_SUPABASE_ANON_KEY\u2069 را تنظیم کنید.';

function mapAuthErrorMessage(error: unknown): string {
  const raw = formatSupabaseError(error);
  const upper = raw.toUpperCase();

  if (upper.includes('INVALID_INVITE_CODE')) {
    return 'INVALID_INVITE_CODE';
  }
  if (upper.includes('INVALID_USERNAME')) {
    return 'INVALID_USERNAME';
  }
  if (upper.includes('USERNAME_TAKEN')) {
    return 'USERNAME_TAKEN';
  }
  if (
    upper.includes('USER ALREADY REGISTERED') ||
    upper.includes('ALREADY EXISTS') ||
    upper.includes('EMAIL ALREADY')
  ) {
    return 'USERNAME_TAKEN';
  }
  if (upper.includes('INVALID LOGIN CREDENTIALS')) {
    return 'INVALID_CREDENTIALS';
  }
  return raw;
}

export interface SignUpParams {
  username: string;
  displayName: string;
  password: string;
  inviteCode: string;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  profileError: string | null;
  loading: boolean;
  configured: boolean;
  signIn: (username: string, password: string) => Promise<{ error: string | null }>;
  signUp: (params: SignUpParams) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfile: (patch: ProfileUpdate) => Promise<{ error: string | null }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const activeUserIdRef = useRef<string | null>(null);
  const profileFetchGenRef = useRef<number>(0);

  const loadProfileForUser = useCallback(
    async (userId: string, expectedGen: number) => {
      const client = getSupabaseClient();
      if (!client) return;

      const { data, error } = await client
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (
        activeUserIdRef.current !== userId ||
        profileFetchGenRef.current !== expectedGen
      ) {
        return;
      }

      if (error) {
        throw new Error(formatSupabaseError(error));
      }
      if (!data) {
        setProfile(null);
        setProfileError('اطلاعات پروفایل برای این حساب پیدا نشد.');
        return;
      }
      setProfile(data);
      setProfileError(null);
    },
    []
  );

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    const syncSession = async (nextSession: Session | null) => {
      if (cancelled) return;
      const nextUser = nextSession?.user ?? null;
      const nextUserId = nextUser?.id ?? null;
      const prevUserId = activeUserIdRef.current;
      const userChanged = prevUserId !== nextUserId;
      const fetchGen = ++profileFetchGenRef.current;

      activeUserIdRef.current = nextUserId;
      setSession(nextSession);
      setUser(nextUser);

      if (!nextUser) {
        setProfile(null);
        setProfileError(null);
        setLoading(false);
        return;
      }

      if (userChanged) {
        // Never leave User A's profile (including is_admin) visible under User B's session.
        setProfile(null);
        setProfileError(null);
        if (prevUserId !== null) {
          setLoading(true);
        }
      }

      try {
        await loadProfileForUser(nextUser.id, fetchGen);
      } catch (err) {
        if (
          !cancelled &&
          activeUserIdRef.current === nextUser.id &&
          profileFetchGenRef.current === fetchGen
        ) {
          console.error('[AuthContext] Failed to load profile:', err);
          setProfile(null);
          setProfileError(formatSupabaseError(err));
        }
      } finally {
        if (
          !cancelled &&
          activeUserIdRef.current === nextUser.id &&
          profileFetchGenRef.current === fetchGen
        ) {
          setLoading(false);
        }
      }
    };

    void client.auth
      .getSession()
      .then(({ data, error }) => {
        if (error) {
          console.error('[AuthContext] getSession failed:', error);
          if (!cancelled) setLoading(false);
          return;
        }
        return syncSession(data.session);
      })
      .catch((err) => {
        console.error('[AuthContext] Unexpected session restore error:', err);
        if (!cancelled) setLoading(false);
      });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      // Defer profile fetch past the auth callback so Supabase's internal lock releases cleanly.
      window.setTimeout(() => {
        void syncSession(nextSession);
      }, 0);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [loadProfileForUser]);

  const applyAuthenticatedSession = useCallback(
    async (
      nextSession: Session | null,
      nextUser: User
    ): Promise<{ error: string | null }> => {
      const prevUserId = activeUserIdRef.current;
      const userChanged = prevUserId !== nextUser.id;
      const fetchGen = ++profileFetchGenRef.current;

      activeUserIdRef.current = nextUser.id;
      setSession(nextSession);
      setUser(nextUser);
      if (userChanged) {
        setProfile(null);
        setProfileError(null);
      }

      try {
        await loadProfileForUser(nextUser.id, fetchGen);
      } catch (profileErr) {
        if (
          activeUserIdRef.current !== nextUser.id ||
          profileFetchGenRef.current !== fetchGen
        ) {
          return { error: null };
        }
        const message = formatSupabaseError(profileErr);
        setProfileError(message);
        return { error: message };
      }
      return { error: null };
    },
    [loadProfileForUser]
  );

  const signIn = useCallback(
    async (username: string, password: string): Promise<{ error: string | null }> => {
      const client = getSupabaseClient();
      if (!client) {
        return { error: SUPABASE_NOT_CONFIGURED_ERROR };
      }
      const normalized = normalizeDigits(username).trim().toLowerCase();
      const email = usernameToSyntheticEmail(normalized);

      const { data, error } = await client.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        return { error: mapAuthErrorMessage(error) };
      }

      if (data.user) {
        return applyAuthenticatedSession(data.session, data.user);
      }
      return { error: null };
    },
    [applyAuthenticatedSession]
  );

  const signUp = useCallback(
    async ({
      username,
      displayName,
      password,
      inviteCode,
    }: SignUpParams): Promise<{ error: string | null }> => {
      const client = getSupabaseClient();
      if (!client) {
        return { error: SUPABASE_NOT_CONFIGURED_ERROR };
      }

      const normalizedUsername = normalizeDigits(username).trim().toLowerCase();
      const normalizedInvite = normalizeDigits(inviteCode).trim().toUpperCase();
      const cleanDisplayName = displayName.trim();
      const email = usernameToSyntheticEmail(normalizedUsername);

      const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL?.trim() ?? '').replace(
        /\/+$/,
        ''
      );
      const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';
      const useSignupFunction =
        import.meta.env.VITE_USE_SIGNUP_FUNCTION === 'true';

      // Opt-in Edge Function validates the invite code before GoTrue checks email
      // uniqueness, eliminating pre-trigger username enumeration.
      if (useSignupFunction && supabaseUrl && supabaseAnonKey) {
        let response: Response;
        try {
          response = await fetch(`${supabaseUrl}/functions/v1/signup`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: supabaseAnonKey,
            },
            body: JSON.stringify({
              username: normalizedUsername,
              password,
              display_name: cleanDisplayName,
              invite_code: normalizedInvite,
            }),
          });
        } catch {
          return { error: 'SIGNUP_UNAVAILABLE' };
        }

        let body: { ok?: boolean; error?: string } | null = null;
        try {
          body = (await response.json()) as { ok?: boolean; error?: string };
        } catch {
          body = null;
        }

        if (!response.ok) {
          if (response.status === 403 || body?.error === 'INVALID_INVITE_CODE') {
            return { error: 'INVALID_INVITE_CODE' };
          }
          if (response.status === 409 || body?.error === 'USERNAME_TAKEN') {
            return { error: 'USERNAME_TAKEN' };
          }
          if (response.status === 400 || body?.error === 'INVALID_INPUT') {
            return {
              error:
                body?.error === 'INVALID_USERNAME'
                  ? 'INVALID_USERNAME'
                  : 'INVALID_INPUT',
            };
          }
          return { error: 'SIGNUP_UNAVAILABLE' };
        }

        if (response.status !== 201 || body?.ok !== true) {
          return { error: 'SIGNUP_UNAVAILABLE' };
        }

        const { data: signInData, error: signInError } =
          await client.auth.signInWithPassword({
            email,
            password,
          });
        if (signInError) {
          return { error: mapAuthErrorMessage(signInError) };
        }
        if (signInData.user) {
          return applyAuthenticatedSession(signInData.session, signInData.user);
        }
        return { error: null };
      }

      // Default path for deployments without supabase/functions/signup enabled.
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name: cleanDisplayName,
            username: normalizedUsername,
            invite_code: normalizedInvite,
          },
        },
      });

      if (error) {
        return { error: mapAuthErrorMessage(error) };
      }

      if (data.session && data.user) {
        return applyAuthenticatedSession(data.session, data.user);
      } else if (data.user && !data.session) {
        return {
          error:
            'حساب ساخته شد، اما تأیید ایمیل در تنظیمات \u2066Supabase Auth\u2069 روشن است. برای ورود مستقیم، گزینه \u2066Confirm email\u2069 را خاموش کنید.',
        };
      }

      return { error: null };
    },
    [applyAuthenticatedSession]
  );

  const signOut = useCallback(async (): Promise<void> => {
    const departingUserId = activeUserIdRef.current;
    const client = getSupabaseClient();
    profileFetchGenRef.current += 1;
    activeUserIdRef.current = null;
    setSession(null);
    setUser(null);
    setProfile(null);
    setProfileError(null);
    setLoading(false);
    clearUserLocalStorage(departingUserId);
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) {
      console.error('[AuthContext] signOut failed:', error);
    }
  }, []);

  const refreshProfile = useCallback(async (): Promise<void> => {
    const currentId = activeUserIdRef.current;
    if (!currentId) return;
    const fetchGen = ++profileFetchGenRef.current;
    try {
      await loadProfileForUser(currentId, fetchGen);
    } catch (err) {
      if (
        activeUserIdRef.current === currentId &&
        profileFetchGenRef.current === fetchGen
      ) {
        setProfileError(formatSupabaseError(err));
      }
    }
  }, [loadProfileForUser]);

  const updateProfile = useCallback(
    async (patch: ProfileUpdate): Promise<{ error: string | null }> => {
      const client = getSupabaseClient();
      const currentId = activeUserIdRef.current;
      if (!client || !currentId) {
        return { error: 'وارد حساب کاربری نشده‌اید.' };
      }

      const { data, error } = await client
        .from('profiles')
        .update(patch)
        .eq('id', currentId)
        .select('*')
        .single();

      if (activeUserIdRef.current !== currentId) {
        return { error: null };
      }
      if (error) {
        return { error: formatSupabaseError(error) };
      }

      setProfile(data);
      return { error: null };
    },
    []
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profile,
      profileError,
      loading,
      configured: isSupabaseConfigured,
      signIn,
      signUp,
      signOut,
      refreshProfile,
      updateProfile,
    }),
    [
      session,
      user,
      profile,
      profileError,
      loading,
      signIn,
      signUp,
      signOut,
      refreshProfile,
      updateProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return ctx;
}
