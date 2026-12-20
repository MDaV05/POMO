import { useEffect, useId, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import { formatLocaleNumber } from '@/lib/dates';
import { sanitizeAvatarUrl } from '@/lib/dither';
import { formatSupabaseError, requireSupabase } from '@/lib/supabase';
import { formatClockMs } from '@/lib/timerEngine';
import type { ActiveSessionRow, StudySessionRow } from '@/types/database';

type VerifiedBlock = Pick<
  StudySessionRow,
  'id' | 'user_id' | 'started_at' | 'ended_at' | 'duration_minutes'
>;

interface TimelineRow {
  userId: string;
  label: string;
  avatarUrl: string | null;
  isMe: boolean;
  blocks: VerifiedBlock[];
  activeStartedMs: number | null;
  lastActivityMs: number;
}

const STOPWATCH_STALE_MS = 6 * 3_600_000;
const POMODORO_PULSE_GRACE_MS = 10_000;
const POMODORO_TARGET_GRACE_MS = 120_000;

/**
 * Mirrors the staleness cutoffs in supabase/schema.sql (get_lobby_ticker / get_leaderboard).
 */
function isActiveSessionFresh(
  session: Pick<ActiveSessionRow, 'mode' | 'started_at' | 'target_ends_at' | 'pulse_expires_at'>,
  nowMs: number
): boolean {
  if (session.mode === 'stopwatch') {
    const startedMs = Date.parse(session.started_at);
    return Number.isFinite(startedMs) && startedMs > nowMs - STOPWATCH_STALE_MS;
  }
  if (session.pulse_expires_at) {
    const pulseMs = Date.parse(session.pulse_expires_at);
    return Number.isFinite(pulseMs) && pulseMs + POMODORO_PULSE_GRACE_MS >= nowMs;
  }
  if (session.target_ends_at) {
    const targetMs = Date.parse(session.target_ends_at);
    return Number.isFinite(targetMs) && targetMs + POMODORO_TARGET_GRACE_MS >= nowMs;
  }
  return false;
}

function formatHourTick(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getInitial(label: string): string {
  const trimmed = label.trim();
  return trimmed ? Array.from(trimmed)[0] : '؟';
}

export function NightShiftTimeline() {
  const { t } = useSettings();
  const { user } = useAuth();
  const { activeSessions, profilesById } = useStudyLive();

  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const [blocks, setBlocks] = useState<VerifiedBlock[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [brokenAvatarUrls, setBrokenAvatarUrls] = useState<Record<string, true>>({});

  const freshActiveSessions = useMemo(
    () => activeSessions.filter((s) => isActiveSessionFresh(s, nowMs)),
    [activeSessions, nowMs]
  );

  const activeKey = useMemo(
    () =>
      freshActiveSessions
        .map((s) => `${s.id}:${s.started_at}`)
        .sort()
        .join('|'),
    [freshActiveSessions]
  );

  // Tick every 1s only when expanded and someone fresh is studying; otherwise every 30s
  useEffect(() => {
    setNowMs(Date.now());
    const intervalMs = expanded && freshActiveSessions.length > 0 ? 1000 : 30_000;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [expanded, freshActiveSessions.length]);

  // Lazy-fetch tonight's verified blocks (last 12h) only when expanded
  useEffect(() => {
    if (!expanded) return;

    let cancelled = false;
    const sinceIso = new Date(Date.now() - 12 * 3_600_000).toISOString();

    async function loadBlocks() {
      try {
        const supabase = requireSupabase();
        const { data, error: fetchError } = await supabase.rpc(
          'get_recent_group_blocks',
          { p_since: sinceIso }
        );

        if (cancelled) return;
        if (fetchError) {
          setError(formatSupabaseError(fetchError));
          return;
        }
        setError(null);
        setBlocks((data ?? []) as VerifiedBlock[]);
      } catch (err) {
        if (!cancelled) {
          setError(formatSupabaseError(err));
        }
      }
    }

    void loadBlocks();
    return () => {
      cancelled = true;
    };
  }, [expanded, activeKey]);

  // Anchor window to 00:00–05:00 during graveyard hours; otherwise rolling 6h window to now
  const { windowStartMs, windowEndMs, ticks } = useMemo(() => {
    const nowDate = new Date(nowMs);
    const hour = nowDate.getHours();
    let start: number;
    let end: number;

    if (hour >= 0 && hour < 5) {
      const midnight = new Date(nowDate);
      midnight.setHours(0, 0, 0, 0);
      start = midnight.getTime();
      end = start + 5 * 3_600_000;
    } else {
      end = nowMs;
      start = end - 6 * 3_600_000;
    }

    const span = Math.max(1, end - start);
    const tickCount = 4;
    const tickMarks = Array.from({ length: tickCount + 1 }, (_, idx) => {
      const ratio = idx / tickCount;
      return {
        ratio,
        label: formatHourTick(start + span * ratio),
      };
    });

    return { windowStartMs: start, windowEndMs: end, ticks: tickMarks };
  }, [nowMs]);

  const spanMs = Math.max(1, windowEndMs - windowStartMs);

  const rows = useMemo<TimelineRow[]>(() => {
    const map = new Map<string, TimelineRow>();

    const ensureRow = (userId: string): TimelineRow => {
      const existing = map.get(userId);
      if (existing) return existing;
      const isMe = user?.id === userId;
      const profile = profilesById[userId];
      const label = isMe
        ? t.nightShift.you
        : profile?.display_name || profile?.username || userId.slice(0, 6);
      const created: TimelineRow = {
        userId,
        label,
        avatarUrl: sanitizeAvatarUrl(profile?.avatar_url),
        isMe,
        blocks: [],
        activeStartedMs: null,
        lastActivityMs: 0,
      };
      map.set(userId, created);
      return created;
    };

    for (const block of blocks) {
      const endMs = new Date(block.ended_at).getTime();
      if (!Number.isFinite(endMs) || endMs < windowStartMs) continue;
      const row = ensureRow(block.user_id);
      row.blocks.push(block);
      if (endMs > row.lastActivityMs) row.lastActivityMs = endMs;
    }

    for (const session of freshActiveSessions) {
      const startedMs = new Date(session.started_at).getTime();
      if (!Number.isFinite(startedMs)) continue;
      const row = ensureRow(session.user_id);
      row.activeStartedMs = startedMs;
      row.lastActivityMs = nowMs + 1;
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.isMe !== b.isMe) return a.isMe ? -1 : 1;
      const aActive = a.activeStartedMs !== null;
      const bActive = b.activeStartedMs !== null;
      if (aActive !== bActive) return aActive ? -1 : 1;
      return b.lastActivityMs - a.lastActivityMs;
    });
  }, [
    blocks,
    freshActiveSessions,
    profilesById,
    user?.id,
    t.nightShift.you,
    windowStartMs,
    nowMs,
  ]);

  return (
    <section
      aria-label={t.nightShift.title}
      className="glass-panel w-full overflow-hidden rounded-2xl"
    >
      {/* Slim collapsible header row */}
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition-colors hover:bg-desk-elevated/40 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs font-semibold text-desk-ink">
            {t.nightShift.title} · {t.nightShift.today}
          </span>
          {freshActiveSessions.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 text-xs font-medium leading-none text-accent">
              <span
                className="size-1.5 animate-pulse-soft rounded-full bg-accent"
                aria-hidden="true"
              />
              {formatLocaleNumber(freshActiveSessions.length, 'fa')} {t.nightShift.activeCount}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span dir="ltr" className="font-telemetry text-xs text-desk-muted">
            {formatHourTick(windowStartMs)}–{formatHourTick(windowEndMs)}
          </span>
          <ChevronDown
            className={`size-4 text-desk-muted transition-transform duration-200 ${
              expanded ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </div>
      </button>

      {expanded && (
        <div id={panelId} className="border-t border-desk-line">
          {error && (
            <p
              role="alert"
              className="mx-4 mt-3 rounded-xl border border-accent/40 bg-desk-elevated px-3 py-2 text-xs font-medium text-desk-ink"
            >
              {error}
            </p>
          )}

          {rows.length === 0 ? (
            <p className="px-4 py-4 text-center text-xs text-desk-muted">
              {t.nightShift.empty}
            </p>
          ) : (
            <div className="space-y-3 px-4 py-3.5">
              {/* Axis labels (left-to-right chronological inside LTR track) */}
              <div className="grid grid-cols-[minmax(6rem,8.5rem)_minmax(0,1fr)] items-center gap-3">
                <span aria-hidden="true" />
                <div
                  dir="ltr"
                  className="font-telemetry flex items-center justify-between text-xs text-desk-muted"
                >
                  {ticks.map((tick) => (
                    <span key={tick.ratio}>{tick.label}</span>
                  ))}
                </div>
              </div>

              {rows.map((row) => {
                const activeElapsedMs =
                  row.activeStartedMs !== null
                    ? Math.max(0, nowMs - row.activeStartedMs)
                    : 0;
                const activeStartPct =
                  row.activeStartedMs !== null
                    ? Math.max(
                        0,
                        Math.min(100, ((row.activeStartedMs - windowStartMs) / spanMs) * 100)
                      )
                    : 0;
                const activeEndPct =
                  row.activeStartedMs !== null
                    ? Math.max(
                        activeStartPct + 1.5,
                        Math.min(100, ((nowMs - windowStartMs) / spanMs) * 100)
                      )
                    : 0;

                return (
                  <div
                    key={row.userId}
                    className="grid grid-cols-[minmax(6rem,8.5rem)_minmax(0,1fr)] items-center gap-3"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {row.avatarUrl && !brokenAvatarUrls[row.avatarUrl] ? (
                        <img
                          src={row.avatarUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={() => {
                            const url = row.avatarUrl;
                            if (url) {
                              setBrokenAvatarUrls((prev) =>
                                prev[url] ? prev : { ...prev, [url]: true }
                              );
                            }
                          }}
                          className="size-6 shrink-0 rounded-full border border-desk-line object-cover"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                            row.activeStartedMs !== null
                              ? 'border-accent/40 bg-accent-soft text-accent'
                              : 'border-desk-line bg-desk-elevated text-desk-muted'
                          }`}
                        >
                          {getInitial(row.label)}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <span
                          dir="auto"
                          className={`block truncate text-xs ${
                            row.activeStartedMs !== null
                              ? 'font-semibold text-desk-ink'
                              : 'text-desk-muted'
                          }`}
                        >
                          {row.label}
                        </span>
                        {row.activeStartedMs !== null && (
                          <span
                            dir="ltr"
                            className="font-telemetry block text-xs leading-tight text-accent"
                          >
                            {formatClockMs(activeElapsedMs, {
                              forceHours: activeElapsedMs >= 3_600_000,
                            })}
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      dir="ltr"
                      className="relative h-3.5 w-full overflow-hidden rounded-full border border-desk-line bg-desk-bg/65"
                    >
                      {/* Subtle vertical grid dividers */}
                      {ticks.slice(1, -1).map((tick) => (
                        <span
                          key={tick.ratio}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 w-px bg-desk-line"
                          style={{ insetInlineStart: `${tick.ratio * 100}%` }}
                        />
                      ))}

                      {/* Completed verified blocks */}
                      {row.blocks.map((block) => {
                        const startMs = new Date(block.started_at).getTime();
                        const endMs = new Date(block.ended_at).getTime();
                        const clippedStart = Math.max(windowStartMs, startMs);
                        const clippedEnd = Math.min(windowEndMs, endMs);
                        if (clippedEnd <= clippedStart) return null;
                        const startPct = ((clippedStart - windowStartMs) / spanMs) * 100;
                        const widthPct = Math.max(
                          1.5,
                          ((clippedEnd - clippedStart) / spanMs) * 100
                        );
                        return (
                          <span
                            key={block.id}
                            title={`${formatHourTick(startMs)}–${formatHourTick(endMs)}`}
                            className="absolute inset-y-0.5 rounded-full bg-desk-ink/35"
                            style={{
                              insetInlineStart: `${startPct}%`,
                              width: `${widthPct}%`,
                            }}
                          />
                        );
                      })}

                      {/* Active live block in accent color */}
                      {row.activeStartedMs !== null && (
                        <span
                          aria-label={t.stamps.live}
                          className="absolute inset-y-0.5 rounded-full bg-accent"
                          style={{
                            insetInlineStart: `${activeStartPct}%`,
                            width: `${Math.max(1.5, activeEndPct - activeStartPct)}%`,
                          }}
                        >
                          <span
                            aria-hidden="true"
                            className="animate-pulse-soft absolute inset-y-0.5 end-0.5 w-1.5 rounded-full bg-accent-ink/70"
                          />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
