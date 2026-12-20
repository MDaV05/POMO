import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { newDate as newJalaliDate } from 'date-fns-jalali';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import {
  addJalaliMonths,
  formatEventDayHeading,
  getCalendarEventStatus,
  getDayKey,
  getJalaliMonthGrid,
  getJalaliMonthTitle,
  parseDayKey,
  type CalendarGridDay,
} from '@/lib/calendar';
import { dateToJalaliParts, formatLocaleNumber } from '@/lib/dates';
import type { CalendarEventView } from '@/types/database';
import { CalendarDayComposer } from './CalendarDayComposer';
import { CalendarEventCard } from './CalendarEventCard';
import { CalendarEventModal } from './CalendarEventModal';
import { formatCalendarError } from './calendarErrors';

type UpcomingFilter = 'all' | 'public' | 'hosting' | 'joined';

const WEEKDAY_LABELS_FA = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
] as const;

const WEEKDAY_SHORT_FA = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] as const;

export interface CalendarPageProps {
  onStartFocusForEvent: (event: CalendarEventView) => void;
}

export function CalendarPage({ onStartFocusForEvent }: CalendarPageProps) {
  const { t, now } = useSettings();
  const { profile } = useAuth();
  const {
    calendarEvents,
    calendarEventsLoading,
    calendarEventsError,
    refreshCalendarEvents,
  } = useStudyLive();

  const nowParts = dateToJalaliParts(now);
  const [viewYear, setViewYear] = useState<number>(nowParts.year);
  const [viewMonth, setViewMonth] = useState<number>(nowParts.month);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() =>
    getDayKey(now)
  );
  const [upcomingFilter, setUpcomingFilter] = useState<UpcomingFilter>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventView | null>(
    null
  );
  const [notice, setNotice] = useState<string | null>(null);
  const composerTitleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const nowMs = now.getTime();

  const gridDays = useMemo(
    () => getJalaliMonthGrid(viewYear, viewMonth, now),
    [viewYear, viewMonth, now]
  );

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEventView[]>();
    for (const event of calendarEvents) {
      const key = getDayKey(event.starts_at);
      if (!key) continue;
      const list = map.get(key) ?? [];
      list.push(event);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
          a.created_at.localeCompare(b.created_at)
      );
    }
    return map;
  }, [calendarEvents]);

  const selectedDayEvents = useMemo(
    () => eventsByDay.get(selectedDayKey) ?? [],
    [eventsByDay, selectedDayKey]
  );

  const selectedDayDate = useMemo<Date>(() => {
    const gridDay = gridDays.find(
      (day) => getDayKey(day.date) === selectedDayKey
    );
    if (gridDay) return gridDay.date;
    return parseDayKey(selectedDayKey) ?? now;
  }, [gridDays, selectedDayKey, now]);

  const selectedDayHeading = useMemo(
    () => formatEventDayHeading(selectedDayDate),
    [selectedDayDate]
  );

  const upcomingEvents = useMemo(
    () =>
      calendarEvents
        .filter(
          (event) =>
            getCalendarEventStatus(event.starts_at, event.ends_at, nowMs) !==
            'ended'
        )
        .sort(
          (a, b) =>
            Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
            a.created_at.localeCompare(b.created_at)
        ),
    [calendarEvents, nowMs]
  );

  const filteredUpcoming = useMemo(() => {
    switch (upcomingFilter) {
      case 'public':
        return upcomingEvents.filter((event) => event.is_public);
      case 'hosting':
        return upcomingEvents.filter((event) => event.is_owner);
      case 'joined':
        return upcomingEvents.filter(
          (event) => event.is_joined && !event.is_owner
        );
      case 'all':
      default:
        return upcomingEvents;
    }
  }, [upcomingEvents, upcomingFilter]);

  const filterOptions: Array<{ id: UpcomingFilter; label: string }> = [
    { id: 'all', label: t.calendar.filterAll },
    { id: 'public', label: t.calendar.filterPublic },
    { id: 'hosting', label: t.calendar.filterHosting },
    { id: 'joined', label: t.calendar.filterJoined },
  ];

  const handleShiftMonth = useCallback(
    (delta: number) => {
      const next = addJalaliMonths(viewYear, viewMonth, delta);
      setViewYear(next.year);
      setViewMonth(next.month);
      const current = dateToJalaliParts(now);
      if (next.year === current.year && next.month === current.month) {
        setSelectedDayKey(getDayKey(now));
      } else {
        const firstOfMonth = newJalaliDate(
          next.year,
          next.month - 1,
          1,
          12,
          0,
          0,
          0
        );
        setSelectedDayKey(getDayKey(firstOfMonth));
      }
    },
    [viewYear, viewMonth, now]
  );

  const handleGoToday = useCallback(() => {
    const current = dateToJalaliParts(now);
    setViewYear(current.year);
    setViewMonth(current.month);
    setSelectedDayKey(getDayKey(now));
  }, [now]);

  const handleSelectDay = useCallback((day: CalendarGridDay) => {
    setSelectedDayKey(getDayKey(day.date));
    if (!day.inCurrentMonth) {
      setViewYear(day.jalaliYear);
      setViewMonth(day.jalaliMonth);
    }
  }, []);

  const handleFocusComposer = useCallback(() => {
    const input = composerTitleRef.current;
    if (!input) return;
    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input.focus();
  }, []);

  const handleOpenEdit = useCallback((event: CalendarEventView) => {
    setEditingEvent(event);
    setModalOpen(true);
  }, []);

  const handleCloseModal = useCallback(() => {
    setModalOpen(false);
    setEditingEvent(null);
  }, []);

  const handleNotice = useCallback((message: string) => {
    setNotice(message);
  }, []);

  const isFirstLoad = calendarEventsLoading && calendarEvents.length === 0;

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5 px-3 py-4 pb-20 sm:px-5 md:pb-10">
      <header className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <h1 className="font-display-tight text-2xl font-bold text-desk-ink sm:text-3xl">
            {t.calendar.heading}
          </h1>
          <p className="mt-1 text-xs text-desk-muted">{t.calendar.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={handleFocusComposer}
          className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-accent-ink transition-all hover:brightness-105"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>{t.calendar.newEvent}</span>
        </button>
      </header>

      {calendarEventsError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent/45 bg-accent-soft px-4 py-3 text-xs text-desk-ink"
        >
          <span className="flex min-w-0 items-start gap-2">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-accent"
              aria-hidden="true"
            />
            <span dir="rtl" className="min-w-0 break-words font-medium">
              {formatCalendarError(
                calendarEventsError,
                t.calendar.loadError,
                t
              )}
            </span>
          </span>
          <button
            type="button"
            disabled={calendarEventsLoading}
            onClick={() => void refreshCalendarEvents()}
            className="pressable inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-desk-line-strong bg-desk-bg/70 px-3.5 text-xs font-semibold text-desk-ink transition-colors hover:bg-desk-elevated disabled:opacity-45"
          >
            <RefreshCw
              className={`size-3.5 ${calendarEventsLoading ? 'animate-pulse-soft' : ''}`}
              aria-hidden="true"
            />
            <span>{t.app.retry}</span>
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-2xl border border-desk-line-strong bg-desk-elevated/90 px-4 py-2.5 text-xs text-desk-ink shadow-sm"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Check className="size-4 shrink-0 text-accent" aria-hidden="true" />
            <span className="break-words">{notice}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label={t.app.close}
            className="pressable inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-desk-line bg-desk-bg/55 text-desk-muted transition-colors hover:bg-desk-surface hover:text-desk-ink"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,0.75fr)] xl:items-start">
        <section
          aria-label={t.calendar.heading}
          className="glass-panel min-w-0 overflow-hidden rounded-2xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-desk-line bg-desk-surface/65 px-3.5 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => handleShiftMonth(-1)}
                aria-label={t.calendar.prevMonth}
                title={t.calendar.prevMonth}
                className="pressable inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-desk-line bg-desk-bg/60 text-desk-ink transition-colors hover:border-desk-line-strong hover:bg-desk-elevated"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
              <h2
                dir="rtl"
                aria-live="polite"
                className="font-display-tight min-w-36 px-1 text-center text-lg font-bold text-desk-ink sm:text-xl"
              >
                {getJalaliMonthTitle(viewYear, viewMonth)}
              </h2>
              <button
                type="button"
                onClick={() => handleShiftMonth(1)}
                aria-label={t.calendar.nextMonth}
                title={t.calendar.nextMonth}
                className="pressable inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-desk-line bg-desk-bg/60 text-desk-ink transition-colors hover:border-desk-line-strong hover:bg-desk-elevated"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              onClick={handleGoToday}
              className="pressable inline-flex min-h-10 items-center rounded-full border border-desk-line-strong bg-desk-bg/60 px-4 text-xs font-medium text-desk-ink transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent"
            >
              {t.calendar.today}
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5 border-b border-desk-line/70 px-2.5 py-2 sm:gap-2 sm:px-3">
            {WEEKDAY_LABELS_FA.map((label, index) => (
              <div
                key={label}
                className="text-center text-xs font-medium text-desk-muted"
              >
                <span className="hidden sm:inline">{label}</span>
                <span className="sm:hidden" aria-hidden="true">
                  {WEEKDAY_SHORT_FA[index]}
                </span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5 p-2.5 sm:gap-2 sm:p-3">
            {gridDays.map((day) => {
              const key = getDayKey(day.date);
              const dayEvents = eventsByDay.get(key) ?? [];
              const isSelected = key === selectedDayKey;
              const cellTone = isSelected
                ? 'bg-accent text-accent-ink shadow-sm border border-accent'
                : day.isToday
                  ? 'bg-accent-soft/40 text-desk-ink ring-1 ring-accent/50 border border-transparent hover:bg-accent-soft/65'
                  : day.inCurrentMonth
                    ? 'bg-desk-bg/45 text-desk-ink border border-desk-line/60 hover:bg-desk-elevated/80 hover:border-desk-line-strong'
                    : 'bg-transparent text-desk-muted/70 border border-transparent hover:bg-desk-elevated/45 hover:text-desk-muted';
              const dayNumberLabel = formatLocaleNumber(day.jalaliDay, 'fa');
              const todayLabel = day.isToday ? `، ${t.calendar.today}` : '';
              const eventsLabel =
                dayEvents.length > 0
                  ? `، ${formatLocaleNumber(dayEvents.length, 'fa')} برنامه`
                  : '';
              return (
                <button
                  key={key}
                  type="button"
                  dir="rtl"
                  onClick={() => handleSelectDay(day)}
                  aria-pressed={isSelected}
                  aria-label={`${formatEventDayHeading(day.date)}${todayLabel}${eventsLabel}`}
                  className={`pressable relative flex min-h-16 flex-col justify-between rounded-xl p-2 text-start transition-colors sm:min-h-20 sm:p-2.5 ${cellTone}`}
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className={`font-sans text-xs tabular-nums sm:text-sm ${
                        isSelected || day.isToday
                          ? 'font-bold'
                          : 'font-semibold'
                      }`}
                    >
                      {dayNumberLabel}
                    </span>
                    {day.isToday && (
                      <span
                        className={`size-1.5 rounded-full ${
                          isSelected ? 'bg-accent-ink' : 'bg-accent'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                  </span>

                  <span className="flex items-end justify-between gap-1">
                    <span
                      className={`font-sans text-xs tabular-nums ${
                        isSelected
                          ? 'text-accent-ink/75'
                          : 'text-desk-muted'
                      }`}
                    >
                      {formatLocaleNumber(day.gregorianDay, 'fa')}
                    </span>
                    {dayEvents.length > 0 && (
                      <span
                        className="flex items-center gap-1"
                        aria-hidden="true"
                      >
                        {dayEvents.slice(0, 3).map((_event, index) => (
                          <span
                            key={`${key}-dot-${index}`}
                            className={`block size-1.5 rounded-full ${
                              isSelected
                                ? 'bg-accent-ink'
                                : day.inCurrentMonth
                                  ? 'bg-accent'
                                  : 'bg-desk-muted/75'
                            }`}
                          />
                        ))}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <aside
          aria-label={t.calendar.selectedDayAgenda}
          className="glass-panel min-w-0 overflow-hidden rounded-2xl xl:sticky xl:top-14"
        >
          <div className="flex items-center justify-between gap-2 border-b border-desk-line bg-desk-surface/65 px-4 py-3.5">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-desk-ink">
                {t.calendar.selectedDayAgenda}
              </h2>
              <p dir="rtl" className="mt-0.5 truncate text-xs text-desk-muted">
                {selectedDayHeading}
              </p>
            </div>
            <span className="font-sans inline-flex shrink-0 items-center rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold tabular-nums text-accent">
              {formatLocaleNumber(selectedDayEvents.length, 'fa')}
            </span>
          </div>

          <CalendarDayComposer
            ref={composerTitleRef}
            selectedDate={selectedDayDate}
            onCreated={handleNotice}
          />

          <div className="space-y-3 p-3.5">
            {isFirstLoad ? (
              <div
                className="space-y-3"
                aria-busy="true"
                aria-label={t.app.loading}
              >
                {[0, 1].map((index) => (
                  <div
                    key={index}
                    className="h-32 animate-pulse-soft rounded-2xl border border-desk-line bg-desk-bg/50"
                  />
                ))}
              </div>
            ) : selectedDayEvents.length === 0 ? (
              <p className="flex items-center justify-center gap-2 py-6 text-center text-xs text-desk-muted">
                <CalendarDays
                  className="size-4 shrink-0 text-desk-muted"
                  aria-hidden="true"
                />
                <span>{t.calendar.noEventsForDay}</span>
              </p>
            ) : (
              selectedDayEvents.map((event) => (
                <CalendarEventCard
                  key={event.id}
                  event={event}
                  nowMs={nowMs}
                  isAdmin={Boolean(profile?.is_admin)}
                  onEdit={handleOpenEdit}
                  onStartFocus={onStartFocusForEvent}
                  onNotice={handleNotice}
                />
              ))
            )}
          </div>
        </aside>
      </div>

      <section aria-label={t.calendar.upcoming} className="space-y-3.5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display-tight text-xl font-bold text-desk-ink sm:text-2xl">
              {t.calendar.upcoming}
            </h2>
            <p className="mt-1 text-xs text-desk-muted">
              {t.calendar.upcomingHint}
            </p>
          </div>

          <div
            role="group"
            aria-label={t.calendar.filterLabel}
            className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-desk-line bg-desk-surface/75 p-1 backdrop-blur-md sm:rounded-full"
          >
            {filterOptions.map((option) => {
              const active = upcomingFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setUpcomingFilter(option.id)}
                  className={`pressable min-h-10 rounded-full px-3.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-accent font-semibold text-accent-ink shadow-sm'
                      : 'text-desk-muted hover:bg-desk-elevated/70 hover:text-desk-ink'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {isFirstLoad ? (
          <div
            className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3"
            aria-busy="true"
            aria-label={t.app.loading}
          >
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                className="h-48 animate-pulse-soft rounded-2xl border border-desk-line bg-desk-surface/70"
              />
            ))}
          </div>
        ) : filteredUpcoming.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-desk-line bg-desk-surface/40 px-4 py-10 text-center">
            <CalendarDays
              className="size-5 text-desk-muted"
              aria-hidden="true"
            />
            <p className="text-xs text-desk-muted">{t.calendar.noUpcoming}</p>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {filteredUpcoming.map((event) => (
              <CalendarEventCard
                key={event.id}
                event={event}
                nowMs={nowMs}
                isAdmin={Boolean(profile?.is_admin)}
                onEdit={handleOpenEdit}
                onStartFocus={onStartFocusForEvent}
                onNotice={handleNotice}
              />
            ))}
          </div>
        )}
      </section>

      <CalendarEventModal
        open={modalOpen}
        event={editingEvent}
        onClose={handleCloseModal}
        onSaved={handleNotice}
      />
    </div>
  );
}
