import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Play } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import {
  canStartFocusForEvent,
  formatEventTimeRange,
  getCalendarEventStatus,
} from '@/lib/calendar';
import type { CalendarEventView } from '@/types/database';

export interface UpcomingTaskStripProps {
  onStartFocus: (event: CalendarEventView) => void;
  variant?: 'bar' | 'pill';
}

export function UpcomingTaskStrip({
  onStartFocus,
  variant = 'bar',
}: UpcomingTaskStripProps) {
  const { t, now } = useSettings();
  const { calendarEvents } = useStudyLive();
  const nowMs = now.getTime();

  const chosen = useMemo<CalendarEventView | null>(() => {
    const relevant = calendarEvents
      .filter((event) => event.is_joined || event.is_owner)
      .map((event) => ({
        event,
        status: getCalendarEventStatus(event.starts_at, event.ends_at, nowMs),
      }))
      .filter((item) => item.status !== 'ended');

    const live = relevant
      .filter((item) => item.status === 'live')
      .sort((a, b) => {
        const aStart = Date.parse(a.event.starts_at);
        const bStart = Date.parse(b.event.starts_at);
        return aStart - bStart;
      });
    if (live.length > 0) return live[0].event;

    const upcoming = relevant
      .filter((item) => item.status === 'upcoming')
      .sort((a, b) => {
        const aStart = Date.parse(a.event.starts_at);
        const bStart = Date.parse(b.event.starts_at);
        return aStart - bStart;
      });
    return upcoming[0]?.event ?? null;
  }, [calendarEvents, nowMs]);

  if (!chosen) {
    if (variant === 'pill') {
      return null;
    }
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-desk-line bg-desk-surface/60 px-3 py-2 backdrop-blur-md">
        <p className="flex items-center gap-1.5 text-xs text-desk-muted">
          <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t.calendar.noUpcomingCompact}</span>
        </p>
        <Link
          to="/calendar"
          className="pressable inline-flex min-h-8 items-center rounded-full border border-desk-line-strong bg-desk-bg/60 px-3 text-xs text-desk-muted hover:border-accent hover:text-desk-ink"
        >
          {t.calendar.openCalendar}
        </Link>
      </div>
    );
  }

  const status = getCalendarEventStatus(
    chosen.starts_at,
    chosen.ends_at,
    nowMs
  );
  const canStart = canStartFocusForEvent(
    chosen,
    nowMs,
    chosen.is_joined || chosen.is_owner
  ).allowed;

  if (variant === 'pill') {
    return (
      <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 rounded-2xl border border-desk-line bg-desk-surface/80 px-4 py-1.5 text-xs backdrop-blur-md sm:rounded-full">
        {status === 'live' ? (
          <span
            className="size-2 shrink-0 animate-pulse-soft rounded-full bg-accent"
            aria-hidden="true"
          />
        ) : (
          <CalendarDays
            className="size-3.5 shrink-0 text-desk-muted"
            aria-hidden="true"
          />
        )}
        <Link
          to="/calendar"
          className="min-w-0 max-w-[14rem] truncate font-medium text-desk-ink transition-colors hover:text-accent hover:underline hover:underline-offset-4 sm:max-w-[18rem]"
        >
          {chosen.title}
        </Link>
        <span
          dir="rtl"
          className="shrink-0 whitespace-nowrap text-xs text-desk-muted tabular-nums"
        >
          {formatEventTimeRange(chosen.starts_at, chosen.ends_at)}
        </span>
        {canStart ? (
          <button
            type="button"
            onClick={() => onStartFocus(chosen)}
            className="pressable inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-desk-line-strong bg-desk-elevated/70 px-3 py-1 text-xs font-medium text-accent transition-colors hover:border-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Play className="size-3 shrink-0" aria-hidden="true" />
            <span>{t.calendar.startFocus}</span>
          </button>
        ) : (
          <Link
            to="/calendar"
            className="pressable inline-flex min-h-9 shrink-0 items-center rounded-full border border-desk-line bg-desk-bg/50 px-3 py-1 text-xs text-desk-muted transition-colors hover:border-desk-line-strong hover:text-desk-ink"
          >
            {t.calendar.openCalendar}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-desk-line bg-desk-surface/60 px-3 py-2 backdrop-blur-md">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span
          className={
            status === 'live'
              ? 'inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent'
              : 'inline-flex shrink-0 items-center gap-1.5 rounded-full border border-desk-line-strong px-2.5 py-0.5 text-xs font-medium text-desk-muted'
          }
        >
          {status === 'live' && (
            <span
              className="size-1.5 animate-pulse-soft rounded-full bg-accent"
              aria-hidden="true"
            />
          )}
          {status === 'live' ? t.calendar.liveNow : t.calendar.nextUp}
        </span>
        <div className="min-w-0 flex-1">
          <Link
            to="/calendar"
            className="block truncate text-xs font-semibold text-desk-ink hover:text-accent hover:underline hover:underline-offset-4"
          >
            {chosen.title}
          </Link>
          <p dir="rtl" className="truncate text-xs text-desk-muted tabular-nums">
            {formatEventTimeRange(chosen.starts_at, chosen.ends_at)}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {canStart ? (
          <button
            type="button"
            onClick={() => onStartFocus(chosen)}
            className="pressable inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent px-3 text-xs font-semibold text-accent-ink hover:brightness-105"
          >
            <Play className="size-3" aria-hidden="true" />
            <span>{t.calendar.startFocus}</span>
          </button>
        ) : (
          <Link
            to="/calendar"
            className="pressable inline-flex min-h-9 items-center rounded-full border border-desk-line-strong bg-desk-bg/60 px-3 text-xs text-desk-muted hover:text-desk-ink"
          >
            {t.calendar.openCalendar}
          </Link>
        )}
      </div>
    </div>
  );
}
