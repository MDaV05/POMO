import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { createElement, type ReactNode } from 'react';
import type { IncidentRow, ProfileRow } from '@/types/database';
import {
  getBrowserNotifEnabledKey,
  getRoastCooldownsKey,
} from '@/lib/roastEngine';
import { getTimerStorageKey } from '@/lib/timerEngine';

type AuthListener = (event: AuthChangeEvent, session: Session | null) => void;
type PostgresHandler = (payload: { eventType: string; new: unknown }) => void;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeSession(userId: string, username: string): Session {
  const user: User = {
    id: userId,
    app_metadata: {},
    user_metadata: { username },
    aud: 'authenticated',
    created_at: '2026-12-20T00:00:00.000Z',
    email: `${username}@users.pomo.club`,
  };
  return {
    access_token: `token-${userId}`,
    refresh_token: `refresh-${userId}`,
    expires_in: 3600,
    token_type: 'bearer',
    user,
  };
}

function makeProfile(overrides: Partial<ProfileRow> & { id: string }): ProfileRow {
  return {
    username: overrides.id,
    display_name: overrides.id,
    avatar_url: null,
    hostility_mode: 'quiet',
    alerts_muted: true,
    afk_count: 0,
    is_admin: false,
    timezone: 'Asia/Tehran',
    created_at: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

function makeIncident(
  id: string,
  eventType: IncidentRow['event_type'],
  actorId = 'user-b'
): IncidentRow {
  return {
    id,
    event_type: eventType,
    actor_id: actorId,
    target_id: null,
    payload: {},
    created_at: '2026-12-20T12:00:00.000Z',
  };
}

const mockState = vi.hoisted(() => ({
  initialSession: null as Session | null,
  authListeners: new Set<AuthListener>(),
  incidentHandlers: [] as PostgresHandler[],
  profileResolver: async (
    _userId: string
  ): Promise<{ data: ProfileRow | null; error: null }> => ({
    data: null,
    error: null,
  }),
  rpc: vi.fn(async (_fn: string) => ({ data: [], error: null })),
  signOut: vi.fn(async () => ({ error: null })),
  removeChannel: vi.fn(async () => 'ok'),
}));

vi.mock('@/lib/supabase', () => {
  function makeQueryBuilder(table: string) {
    let eqId: string | null = null;
    let isMaybeSingle = false;

    const execute = async () => {
      if (table === 'profiles' && isMaybeSingle && eqId !== null) {
        return mockState.profileResolver(eqId);
      }
      if (isMaybeSingle) {
        return { data: null, error: null };
      }
      return { data: [], error: null };
    };

    const builder = {
      select: () => builder,
      eq: (col: string, val: string) => {
        if (col === 'id') {
          eqId = val;
        }
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      maybeSingle: () => {
        isMaybeSingle = true;
        return execute();
      },
      then: (
        onFulfilled?: ((value: { data: unknown; error: null }) => unknown) | null,
        onRejected?: ((reason: unknown) => unknown) | null
      ) => execute().then(onFulfilled, onRejected),
    };

    return builder;
  }

  const fakeClient = {
    auth: {
      getSession: async () => ({
        data: { session: mockState.initialSession },
        error: null,
      }),
      onAuthStateChange: (cb: AuthListener) => {
        mockState.authListeners.add(cb);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                mockState.authListeners.delete(cb);
              },
            },
          },
        };
      },
      signOut: mockState.signOut,
    },
    from: (table: string) => makeQueryBuilder(table),
    rpc: (fnName: string) => mockState.rpc(fnName),
    channel: () => {
      const ch = {
        on: (
          _type: string,
          filter: { table?: string; event?: string },
          cb: PostgresHandler
        ) => {
          if (filter.table === 'incidents' && filter.event === 'INSERT') {
            mockState.incidentHandlers.push(cb);
          }
          return ch;
        },
        subscribe: (cb?: (status: string) => void) => {
          cb?.('SUBSCRIBED');
          return ch;
        },
      };
      return ch;
    },
    removeChannel: mockState.removeChannel,
  };

  return {
    isSupabaseConfigured: true,
    getSupabaseClient: () => fakeClient,
    formatSupabaseError: (err: unknown) =>
      err instanceof Error ? err.message : String(err),
    usernameToSyntheticEmail: (username: string) =>
      `${username.trim().toLowerCase()}@users.pomo.club`,
  };
});

import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { StudyLiveProvider, useStudyLive } from '@/contexts/StudyLiveContext';

async function flushMicrotasks(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

function emitAuthChange(event: AuthChangeEvent, session: Session | null): void {
  for (const listener of mockState.authListeners) {
    listener(event, session);
  }
}

describe('AuthContext and StudyLiveContext security guards', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    mockState.initialSession = null;
    mockState.authListeners.clear();
    mockState.incidentHandlers = [];
    mockState.profileResolver = async () => ({ data: null, error: null });
    mockState.rpc.mockClear();
    mockState.signOut.mockClear();
    mockState.removeChannel.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('clears departing user UID-scoped localStorage keys on signOut while preserving pomo_scene_v1', async () => {
    const sessionA = makeSession('user-a', 'ali');
    mockState.initialSession = sessionA;
    mockState.profileResolver = async (id) => ({
      data: makeProfile({ id, username: 'ali', display_name: 'علی' }),
      error: null,
    });

    localStorage.setItem(getTimerStorageKey('user-a'), '{"running":true}');
    localStorage.setItem(getRoastCooldownsKey('user-a'), '{"exam:1":123}');
    localStorage.setItem(getBrowserNotifEnabledKey('user-a'), 'true');
    localStorage.setItem(getTimerStorageKey('user-b'), '{"running":false}');
    localStorage.setItem('pomo_scene_v1', 'noir');

    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(AuthProvider, null, children);
    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await flushMicrotasks();
    });
    expect(result.current.user?.id).toBe('user-a');
    expect(result.current.profile?.id).toBe('user-a');

    await act(async () => {
      await result.current.signOut();
    });

    expect(mockState.signOut).toHaveBeenCalledTimes(1);
    expect(result.current.user).toBeNull();
    expect(result.current.profile).toBeNull();
    expect(localStorage.getItem(getTimerStorageKey('user-a'))).toBeNull();
    expect(localStorage.getItem(getRoastCooldownsKey('user-a'))).toBeNull();
    expect(localStorage.getItem(getBrowserNotifEnabledKey('user-a'))).toBeNull();
    expect(localStorage.getItem(getTimerStorageKey('user-b'))).toBe('{"running":false}');
    expect(localStorage.getItem('pomo_scene_v1')).toBe('noir');
  });

  it('clears User A profile immediately on direct A->B switch and ignores stale A profile fetch', async () => {
    const sessionA = makeSession('user-a', 'admin');
    const sessionB = makeSession('user-b', 'sara');
    const deferredA = createDeferred<{ data: ProfileRow | null; error: null }>();
    const deferredB = createDeferred<{ data: ProfileRow | null; error: null }>();

    mockState.initialSession = sessionA;
    mockState.profileResolver = (id) => {
      if (id === 'user-a') return deferredA.promise;
      return deferredB.promise;
    };

    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(AuthProvider, null, children);
    const { result } = renderHook(() => useAuth(), { wrapper });

    // Let A's profile load first to confirm an already-loaded admin profile is cleared immediately.
    await act(async () => {
      await flushMicrotasks();
    });
    expect(result.current.user?.id).toBe('user-a');
    await act(async () => {
      deferredA.resolve({
        data: makeProfile({
          id: 'user-a',
          username: 'admin',
          display_name: 'مدیر',
          is_admin: true,
        }),
        error: null,
      });
      await flushMicrotasks();
    });
    expect(result.current.profile?.is_admin).toBe(true);

    // Direct A -> B switch while B's profile fetch is still pending.
    await act(async () => {
      emitAuthChange('SIGNED_IN', sessionB);
      vi.advanceTimersByTime(0);
      await flushMicrotasks();
    });
    expect(result.current.user?.id).toBe('user-b');
    expect(result.current.profile).toBeNull();

    // Now test stale A request arriving AFTER B is active.
    const staleA = createDeferred<{ data: ProfileRow | null; error: null }>();
    const freshB = createDeferred<{ data: ProfileRow | null; error: null }>();
    mockState.profileResolver = (id) => {
      if (id === 'user-a') return staleA.promise;
      return freshB.promise;
    };

    // Switch back to A (leave A's fetch unresolved), then rapidly swap to B.
    await act(async () => {
      deferredB.resolve({
        data: makeProfile({ id: 'user-b', username: 'sara', display_name: 'سارا' }),
        error: null,
      });
      await flushMicrotasks();
    });
    expect(result.current.profile?.id).toBe('user-b');

    await act(async () => {
      emitAuthChange('SIGNED_IN', sessionA);
      vi.advanceTimersByTime(0);
      await flushMicrotasks();
    });
    expect(result.current.user?.id).toBe('user-a');
    expect(result.current.profile).toBeNull();

    await act(async () => {
      emitAuthChange('SIGNED_IN', sessionB);
      vi.advanceTimersByTime(0);
      await flushMicrotasks();
    });
    expect(result.current.user?.id).toBe('user-b');
    expect(result.current.profile).toBeNull();

    await act(async () => {
      freshB.resolve({
        data: makeProfile({
          id: 'user-b',
          username: 'sara',
          display_name: 'سارا',
          is_admin: false,
        }),
        error: null,
      });
      await flushMicrotasks();
    });
    expect(result.current.profile?.id).toBe('user-b');
    expect(result.current.profile?.is_admin).toBe(false);

    // Late resolution of stale A must NOT overwrite B.
    await act(async () => {
      staleA.resolve({
        data: makeProfile({
          id: 'user-a',
          username: 'admin',
          display_name: 'مدیر',
          is_admin: true,
        }),
        error: null,
      });
      await flushMicrotasks();
    });
    expect(result.current.user?.id).toBe('user-b');
    expect(result.current.profile?.id).toBe('user-b');
    expect(result.current.profile?.is_admin).toBe(false);
  });

  it('filters non-lifecycle incidents and debounces rapid session_verified refreshes by 400ms', async () => {
    const sessionA = makeSession('user-a', 'ali');
    mockState.initialSession = sessionA;
    mockState.profileResolver = async (id) => ({
      data: makeProfile({
        id,
        username: 'ali',
        display_name: 'علی',
        alerts_muted: true,
      }),
      error: null,
    });

    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(
        MemoryRouter,
        null,
        createElement(
          AuthProvider,
          null,
          createElement(StudyLiveProvider, null, children)
        )
      );

    renderHook(() => useStudyLive(), { wrapper });

    await act(async () => {
      await flushMicrotasks(12);
    });
    expect(mockState.incidentHandlers).toHaveLength(1);

    const activeCallsBefore = mockState.rpc.mock.calls.filter(
      ([fn]) => fn === 'get_group_active_sessions'
    ).length;

    // 20 subject_completed inserts must trigger 0 extra active-session RPC calls.
    await act(async () => {
      for (let i = 0; i < 20; i += 1) {
        mockState.incidentHandlers[0]({
          eventType: 'INSERT',
          new: makeIncident(`subj-${i}`, 'subject_completed'),
        });
      }
      vi.advanceTimersByTime(1000);
      await flushMicrotasks();
    });

    const activeCallsAfterNoise = mockState.rpc.mock.calls.filter(
      ([fn]) => fn === 'get_group_active_sessions'
    ).length;
    expect(activeCallsAfterNoise - activeCallsBefore).toBe(0);

    // 5 rapid session_verified inserts must coalesce into exactly 1 trailing call after 400ms.
    await act(async () => {
      for (let i = 0; i < 5; i += 1) {
        mockState.incidentHandlers[0]({
          eventType: 'INSERT',
          new: makeIncident(`burst-${i}`, 'session_verified'),
        });
        if (i < 4) {
          vi.advanceTimersByTime(100);
        }
      }
      vi.advanceTimersByTime(399);
      await flushMicrotasks();
    });
    expect(
      mockState.rpc.mock.calls.filter(([fn]) => fn === 'get_group_active_sessions')
        .length - activeCallsBefore
    ).toBe(0);

    await act(async () => {
      vi.advanceTimersByTime(1);
      await flushMicrotasks();
    });
    expect(
      mockState.rpc.mock.calls.filter(([fn]) => fn === 'get_group_active_sessions')
        .length - activeCallsBefore
    ).toBe(1);
  });
});
