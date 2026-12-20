import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import { formatDurationMinutes, formatLocaleNumber } from '@/lib/dates';
import { formatSupabaseError, requireSupabase } from '@/lib/supabase';
import type {
  LeaderboardRow,
  ProfileRow,
  TimeWindow,
} from '@/types/database';
import {
  AvatarPortrait,
  FriendProfileDrawer,
} from '@/components/social/FriendProfileDrawer';

const TIME_WINDOWS: TimeWindow[] = ['today', 'week', 'all_time'];

function toFallbackProfile(row: LeaderboardRow): ProfileRow {
  return {
    id: row.user_id,
    username: row.username,
    display_name: row.display_name,
    avatar_url: row.avatar_url,
    is_admin: false,
    hostility_mode: 'passive_aggressive',
    alerts_muted: false,
    timezone: 'Asia/Tehran',
    afk_count: row.afk_count,
    created_at: new Date().toISOString(),
  };
}

export interface LeaderboardViewProps {
  compact?: boolean;
}

export function LeaderboardView({ compact = false }: LeaderboardViewProps) {
  const { t } = useSettings();
  const { user } = useAuth();
  const { lessons, profilesById, activeSessions } = useStudyLive();

  const [timeWindow, setTimeWindow] = useState<TimeWindow>('week');
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedUsers, setExpandedUsers] = useState<Record<string, boolean>>({});
  const [revealedSealed, setRevealedSealed] = useState<Record<string, boolean>>({});
  const [drawerProfile, setDrawerProfile] = useState<ProfileRow | null>(null);
  const requestSeqRef = useRef(0);

  const sharedLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.is_default || l.is_shared)
        .sort((a, b) => a.sort_order - b.sort_order || a.code.localeCompare(b.code)),
    [lessons]
  );

  const activeUserMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const s of activeSessions) {
      map.set(s.user_id, s.lesson_id);
    }
    return map;
  }, [activeSessions]);

  const fetchBoard = useCallback(async () => {
    const reqId = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const supabase = requireSupabase();
      const tzOffsetMinutes = -new Date().getTimezoneOffset();
      const { data, error: rpcError } = await supabase.rpc('get_leaderboard', {
        p_window: timeWindow,
        p_lesson_id: selectedLessonId,
        p_tz_offset_minutes: tzOffsetMinutes,
      });
      if (reqId !== requestSeqRef.current) return;
      if (rpcError) throw rpcError;
      setRows(Array.isArray(data) ? data : []);
    } catch (err) {
      if (reqId !== requestSeqRef.current) return;
      setError(formatSupabaseError(err));
      setRows([]);
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [timeWindow, selectedLessonId]);

  useEffect(() => {
    void fetchBoard();
    return () => {
      requestSeqRef.current += 1;
    };
  }, [fetchBoard]);

  const toggleExpand = (userId: string) => {
    setExpandedUsers((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  const windowLabels: Record<TimeWindow, string> = {
    today: t.leaderboard.today,
    week: t.leaderboard.week,
    all_time: compact ? t.leaderboard.allTimeShort : t.leaderboard.allTime,
  };

  const hasAnyVerified = rows.some((r) => r.total_minutes > 0);
  const maxMinutes = Math.max(1, ...rows.map((r) => r.total_minutes));

  return (
    <section
      className={
        compact
          ? 'flex h-full min-w-0 flex-col bg-transparent'
          : 'mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-6'
      }
    >
      {/* Header */}
      <header
        className={
          compact
            ? 'flex items-center justify-between gap-2 border-b border-desk-line bg-desk-surface/70 px-3.5 py-3'
            : 'glass-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4'
        }
      >
        {compact ? (
          <h2 className="truncate text-xs font-semibold text-desk-ink">
            {t.leaderboard.rollCallShort}
          </h2>
        ) : (
          <h1 className="font-display-tight text-2xl font-bold text-desk-ink sm:text-3xl">
            {t.leaderboard.heading}
          </h1>
        )}

        <button
          type="button"
          onClick={() => void fetchBoard()}
          disabled={loading}
          aria-label={t.leaderboard.refresh}
          className={`pressable inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border border-desk-line-strong bg-desk-bg/60 text-xs font-medium text-desk-ink transition-colors hover:bg-desk-elevated disabled:opacity-50 ${
            compact ? 'min-w-10 px-2.5' : 'px-4'
          }`}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {!compact && <span>{t.leaderboard.refresh}</span>}
        </button>
      </header>

      {/* Timeframe Tabs & Lesson Filter Pills */}
      <div
        className={
          compact
            ? 'space-y-2.5 border-b border-desk-line bg-desk-bg/35 p-3'
            : 'space-y-3'
        }
      >
        <div
          role="tablist"
          aria-label={t.leaderboard.heading}
          className={
            compact
              ? 'grid grid-cols-3 gap-1 rounded-full border border-desk-line bg-desk-surface/80 p-1'
              : 'inline-flex w-full gap-1 rounded-full border border-desk-line bg-desk-surface/80 p-1 sm:w-auto'
          }
        >
          {TIME_WINDOWS.map((win) => {
            const active = timeWindow === win;
            return (
              <button
                key={win}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTimeWindow(win)}
                className={`pressable min-h-10 rounded-full text-xs font-semibold transition-colors ${
                  compact ? 'px-2' : 'flex-1 px-5 sm:flex-none'
                } ${
                  active
                    ? 'bg-accent text-accent-ink'
                    : 'text-desk-muted hover:text-desk-ink'
                }`}
              >
                {windowLabels[win]}
              </button>
            );
          })}
        </div>

        <div
          className={
            compact
              ? 'flex gap-1.5 overflow-x-auto pb-0.5'
              : 'flex flex-wrap gap-2'
          }
          role="group"
          aria-label={t.timer.lessonLabel}
        >
          <button
            type="button"
            aria-pressed={selectedLessonId === null}
            onClick={() => setSelectedLessonId(null)}
            className={`pressable inline-flex min-h-10 shrink-0 items-center rounded-full border px-3.5 text-xs font-medium transition-colors ${
              selectedLessonId === null
                ? 'border-accent/55 bg-accent-soft text-accent'
                : 'border-desk-line bg-desk-surface/75 text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
            }`}
          >
            {compact ? t.leaderboard.allShort : t.leaderboard.allLessons}
          </button>

          {sharedLessons.map((lesson) => {
            const active = selectedLessonId === lesson.id;
            return (
              <button
                key={lesson.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedLessonId(lesson.id)}
                className={`pressable inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-accent/55 bg-accent-soft text-accent'
                    : 'border-desk-line bg-desk-surface/75 text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
                }`}
              >
                {(lesson.code || compact) && (
                  <span
                    className={
                      compact && !lesson.code
                        ? 'font-sans font-semibold'
                        : 'font-telemetry font-semibold'
                    }
                  >
                    {compact ? lesson.code || lesson.title : lesson.code}
                  </span>
                )}
                {!compact && (
                  <span dir="auto" className="max-w-[10rem] truncate">
                    {lesson.title}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading */}
      {loading && (
        <div
          className={compact ? 'space-y-2.5 p-3' : 'space-y-3'}
          aria-live="polite"
          aria-busy="true"
        >
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`flex items-center gap-3 rounded-2xl border border-desk-line bg-desk-surface/80 ${
                compact ? 'p-3' : 'p-4'
              }`}
            >
              <div className="h-7 w-9 animate-pulse-soft rounded-full bg-desk-elevated" />
              <div
                className={`${
                  compact ? 'h-9 w-9' : 'h-11 w-11'
                } animate-pulse-soft rounded-full bg-desk-elevated`}
              />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-28 animate-pulse-soft rounded-full bg-desk-elevated" />
                <div className="h-1.5 w-full max-w-xs animate-pulse-soft rounded-full bg-desk-elevated" />
              </div>
              <div className="h-5 w-14 animate-pulse-soft rounded-full bg-desk-elevated" />
            </div>
          ))}
        </div>
      )}

      {/* Error */}
      {!loading && error && (
        <div
          role="alert"
          className={`space-y-3 rounded-2xl border border-accent/40 bg-desk-surface/90 ${
            compact ? 'm-3 p-4' : 'p-5'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
              aria-hidden="true"
            />
            <div className="min-w-0 space-y-1.5">
              <span className="inline-flex items-center rounded-full border border-dashed border-accent/50 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                {t.stamps.signalLost}
              </span>
              <p className="text-xs break-words text-desk-ink sm:text-sm">
                {error}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void fetchBoard()}
            className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.app.retry}</span>
          </button>
        </div>
      )}

      {/* Empty */}
      {!loading && !error && rows.length === 0 && (
        <div
          className={`rounded-2xl border border-desk-line bg-desk-surface/70 px-4 py-10 text-center text-xs text-desk-muted ${
            compact ? 'm-3' : ''
          }`}
        >
          {t.leaderboard.empty}
        </div>
      )}

      {/* Ranked List */}
      {!loading && !error && rows.length > 0 && (
        <div className={compact ? 'min-w-0 flex-1 overflow-y-auto p-3' : 'space-y-3'}>
          {!hasAnyVerified && (
            <p className="px-1 pb-2 text-xs text-desk-muted">
              {t.leaderboard.empty}
            </p>
          )}

          <ol className={compact ? 'space-y-2.5' : 'space-y-3'}>
            {rows.map((row, index) => {
              const rank = index + 1;
              const isTopRanked = rank === 1 && row.total_minutes > 0;
              const isOwner = user?.id === row.user_id;
              const isLive = row.is_active || activeUserMap.has(row.user_id);
              const liveLessonId =
                isOwner && activeUserMap.has(row.user_id)
                  ? activeUserMap.get(row.user_id) ?? null
                  : row.active_lesson_id;
              const showSealedLesson = isLive && !liveLessonId && !isOwner;
              const isGhosted = !isLive && row.afk_count > 0 && row.total_minutes === 0;
              const expanded = Boolean(expandedUsers[row.user_id]);

              const progressList = Array.isArray(row.shared_lesson_progress)
                ? row.shared_lesson_progress
                : [];
              const visibleProgress = selectedLessonId
                ? progressList.filter((lp) => lp.lesson_id === selectedLessonId)
                : progressList;
              const overallDonePages = visibleProgress.reduce(
                (acc, lp) => acc + (lp.done_pages ?? 0),
                0
              );
              const overallTotalPages = visibleProgress.reduce(
                (acc, lp) => acc + (lp.total_pages ?? 0),
                0
              );
              const overallPercent =
                overallTotalPages > 0
                  ? Math.min(
                      100,
                      Math.round((overallDonePages / overallTotalPages) * 100)
                    )
                  : 0;
              const minutesRatio =
                row.total_minutes > 0
                  ? Math.max(4, Math.round((row.total_minutes / maxMinutes) * 100))
                  : 0;

              const handleOpenDrawer = () => {
                setDrawerProfile(
                  profilesById[row.user_id] ?? toFallbackProfile(row)
                );
              };

              const statusBadge = isLive ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent whitespace-nowrap">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse-soft"
                    aria-hidden="true"
                  />
                  {t.stamps.live}
                </span>
              ) : isGhosted ? (
                <span className="inline-flex items-center rounded-full border border-dashed border-desk-line-strong bg-desk-bg/60 px-2.5 py-0.5 text-xs font-medium text-desk-muted whitespace-nowrap">
                  {t.stamps.ghosted}
                </span>
              ) : row.total_minutes > 0 ? (
                <span className="inline-flex items-center rounded-full border border-desk-line bg-desk-elevated/80 px-2.5 py-0.5 text-xs font-medium text-desk-muted whitespace-nowrap">
                  {t.stamps.verified}
                </span>
              ) : null;

              return (
                <li
                  key={row.user_id}
                  className={`overflow-hidden rounded-2xl border transition-colors ${
                    isTopRanked
                      ? 'border-accent/35 bg-desk-surface/90 hover:border-accent/55'
                      : 'border-desk-line bg-desk-surface/85 hover:border-desk-line-strong'
                  }`}
                >
                  {/* Primary clickable card body */}
                  <div
                    className={`flex flex-col gap-3 transition-colors hover:bg-desk-elevated/60 ${
                      compact ? 'p-3' : 'p-4 sm:p-5'
                    }`}
                  >
                    <div className="flex min-w-0 items-center justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={handleOpenDrawer}
                        aria-label={`${t.leaderboard.openProfile}: ${row.display_name}`}
                        className="pressable flex min-w-0 flex-1 items-center gap-2.5 text-start sm:gap-3"
                      >
                        <span
                          className={`font-telemetry inline-flex shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                            compact ? 'h-7 min-w-8 px-1.5' : 'h-7 min-w-9 px-2'
                          } ${
                            isTopRanked
                              ? 'bg-accent-soft text-accent'
                              : 'bg-desk-bg/60 text-desk-muted'
                          }`}
                        >
                          #{rank}
                        </span>

                        <AvatarPortrait
                          src={row.avatar_url}
                          displayName={row.display_name}
                          username={row.username}
                          size={compact ? 'sm' : 'md'}
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span
                              dir="auto"
                              className={`truncate font-semibold text-desk-ink ${
                                compact ? 'text-xs' : 'text-sm sm:text-base'
                              }`}
                            >
                              {row.display_name}
                            </span>
                            {!compact && statusBadge}
                          </div>
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-desk-muted">
                            <span className="font-telemetry truncate">
                              @{row.username}
                            </span>
                            {row.afk_count > 0 && (
                              <span>
                                {t.leaderboard.afkShort}{' '}
                                {formatLocaleNumber(row.afk_count, 'fa')}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="shrink-0 text-end">
                        <p
                          dir="rtl"
                          className={`font-sans font-semibold tabular-nums whitespace-nowrap text-desk-ink ${
                            compact ? 'text-xs' : 'text-base sm:text-lg'
                          }`}
                        >
                          {formatDurationMinutes(row.total_minutes)}
                        </p>
                        {!compact && (
                          <p className="text-xs text-desk-muted">
                            {t.leaderboard.verifiedHours}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Compact rail secondary status row */}
                    {compact && (statusBadge || showSealedLesson) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 ps-9">
                        {statusBadge}
                        {showSealedLesson && (
                          <button
                            type="button"
                            data-revealed={revealedSealed[row.user_id] ? 'true' : 'false'}
                            onClick={(e) => {
                              e.stopPropagation();
                              setRevealedSealed((p) => ({
                                ...p,
                                [row.user_id]: !p[row.user_id],
                              }));
                            }}
                            className="redacted-bar text-xs"
                            title={t.stamps.sealed}
                          >
                            {t.stamps.sealed}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Non-compact sealed objective indicator */}
                    {!compact && showSealedLesson && (
                      <div className="flex items-center gap-2 text-xs text-desk-muted">
                        <span>{t.leaderboard.liveObjective}</span>
                        <button
                          type="button"
                          data-revealed={revealedSealed[row.user_id] ? 'true' : 'false'}
                          onClick={(e) => {
                            e.stopPropagation();
                            setRevealedSealed((p) => ({
                              ...p,
                              [row.user_id]: !p[row.user_id],
                            }));
                          }}
                          className="redacted-bar text-xs"
                        >
                          {t.stamps.sealed}
                        </button>
                      </div>
                    )}

                    {/* Focus ratio bar */}
                    {hasAnyVerified && (
                      <div
                        className="h-1.5 w-full overflow-hidden rounded-full bg-desk-line"
                        aria-hidden="true"
                      >
                        <div
                          className={`h-full rounded-full transition-[width] duration-300 ${
                            isTopRanked ? 'bg-accent' : 'bg-accent/70'
                          }`}
                          style={{ width: `${minutesRatio}%` }}
                        />
                      </div>
                    )}

                    {/* Shared Lesson Progress Summary Bars */}
                    {visibleProgress.length > 0 && !compact && (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {visibleProgress.map((lp) => {
                          const pct = Math.max(
                            0,
                            Math.min(100, Math.round(lp.percent ?? 0))
                          );
                          return (
                            <div
                              key={lp.lesson_id}
                              className="space-y-1.5 rounded-xl border border-desk-line bg-desk-bg/55 px-3.5 py-2.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="flex min-w-0 items-center gap-1.5 text-desk-ink">
                                  <span className="font-telemetry font-semibold">
                                    {lp.code || lp.title}
                                  </span>
                                  {selectedLessonId && lp.code && (
                                    <span dir="auto" className="truncate text-desk-muted">
                                      {lp.title}
                                    </span>
                                  )}
                                </span>
                                <span className="font-telemetry shrink-0 font-medium text-accent">
                                  {pct}%
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-desk-line">
                                <div
                                  className="h-full rounded-full bg-accent transition-[width] duration-300"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Progress summary + Accordion toggle */}
                    {visibleProgress.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-desk-muted">
                          {t.leaderboard.progressLabel}:{' '}
                          <span className="font-telemetry font-semibold text-desk-ink">
                            {overallPercent}%
                          </span>{' '}
                          {!compact && (
                            <span className="font-telemetry">
                              ({overallDonePages}/{overallTotalPages})
                            </span>
                          )}
                        </span>

                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => toggleExpand(row.user_id)}
                          className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border border-desk-line-strong bg-desk-bg/60 px-3.5 text-xs font-medium text-desk-ink transition-colors hover:bg-desk-elevated"
                        >
                          <span>
                            {compact
                              ? t.leaderboard.filesShort
                              : t.leaderboard.expandSubjects}
                          </span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${
                              expanded ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Expanded Subject-by-Subject Breakdown */}
                  {expanded && visibleProgress.length > 0 && (
                    <div className="border-t border-desk-line bg-desk-bg/45 px-4 py-4 sm:px-5">
                      <div className="space-y-4">
                        {visibleProgress.map((lp) => (
                          <div key={lp.lesson_id} className="space-y-2">
                            <div className="flex items-center justify-between gap-2 border-b border-desk-line pb-2">
                              <div className="flex min-w-0 items-center gap-2">
                                {lp.code && (
                                  <span className="font-telemetry rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
                                    {lp.code}
                                  </span>
                                )}
                                <span
                                  dir="auto"
                                  className="truncate text-xs font-medium text-desk-ink"
                                >
                                  {lp.title}
                                </span>
                              </div>
                              <span className="font-telemetry shrink-0 text-xs text-desk-muted">
                                {lp.done_pages}/{lp.total_pages} ({Math.round(lp.percent)}%)
                              </span>
                            </div>

                            <ul className="divide-y divide-desk-line">
                              {(lp.subjects ?? []).map((subj) => {
                                const subjPct = Math.max(
                                  0,
                                  Math.min(100, Math.round(subj.percent ?? 0))
                                );
                                return (
                                  <li
                                    key={subj.subject_id}
                                    className="flex items-center justify-between gap-2 py-2 text-xs"
                                  >
                                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                      <span
                                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
                                          subj.is_done
                                            ? 'border-accent bg-accent text-accent-ink'
                                            : 'border-desk-line-strong text-transparent'
                                        }`}
                                        aria-hidden="true"
                                      >
                                        <Check className="h-3 w-3" strokeWidth={3} />
                                      </span>
                                      <span
                                        dir="auto"
                                        className={`truncate ${
                                          subj.is_done
                                            ? 'text-desk-muted line-through'
                                            : 'text-desk-ink'
                                        }`}
                                      >
                                        {subj.title}
                                      </span>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-2.5">
                                      <span className="font-telemetry text-xs text-desk-muted">
                                        {subj.current_page}/{subj.total_pages}
                                      </span>
                                      <span
                                        className={`font-telemetry w-10 text-end text-xs font-semibold ${
                                          subj.is_done ? 'text-accent' : 'text-desk-muted'
                                        }`}
                                      >
                                        {subjPct}%
                                      </span>
                                    </div>
                                  </li>
                                );
                              })}
                              {(!lp.subjects || lp.subjects.length === 0) && (
                                <li className="py-2 text-xs text-desk-muted">
                                  {t.lessons.emptySubjects}
                                </li>
                              )}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <FriendProfileDrawer
        profile={drawerProfile}
        open={drawerProfile !== null}
        onClose={() => setDrawerProfile(null)}
      />
    </section>
  );
}
