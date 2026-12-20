import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import {
  addJalaliMonths,
  formatEventDayHeading,
  getDayKey,
  getJalaliMonthGrid,
  getJalaliMonthTitle,
  parseClockInput,
} from '@/lib/calendar';
import { dateToJalaliParts, formatLocaleNumber } from '@/lib/dates';

const WEEKDAY_SHORT_FA = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] as const;

export interface CalendarClockInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
}

/**
 * Plain 24h clock input box (accepts Persian/Arabic/ASCII digits like `18:30`,
 * `۱۸:۳۰`, or `1830`, normalizing to `HH:mm` on blur). Zero browser AM/PM chrome.
 */
export function CalendarClockInput({
  id,
  label,
  value,
  onChange,
  error,
  disabled = false,
}: CalendarClockInputProps) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label
        htmlFor={id}
        className="block text-xs font-medium text-desk-muted"
      >
        {label}
      </label>
      <input
        id={id}
        type="text"
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        maxLength={5}
        placeholder="18:00"
        value={value}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          const parsed = parseClockInput(value);
          if (parsed && parsed.normalized !== value) {
            onChange(parsed.normalized);
          }
        }}
        className={`font-telemetry min-h-10 w-full rounded-xl border bg-desk-bg/65 px-3 text-center text-sm tracking-[0.06em] tabular-nums text-desk-ink transition-colors placeholder:text-desk-muted/70 focus:border-accent focus:outline-none disabled:opacity-45 ${
          error ? 'border-accent ring-1 ring-accent/40' : 'border-desk-line'
        }`}
      />
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-xs leading-snug text-accent"
        >
          {error}
        </p>
      )}
    </div>
  );
}

export interface CalendarMiniDatePickerProps {
  selectedDate: Date;
  onSelectDate: (date: Date) => void;
  referenceDate: Date;
}

/**
 * Compact Saturday-start Jalali day grid for selecting a date by clicking day
 * blocks inside the Edit modal (replaces raw Gregorian `datetime-local`).
 */
export function CalendarMiniDatePicker({
  selectedDate,
  onSelectDate,
  referenceDate,
}: CalendarMiniDatePickerProps) {
  const { t } = useSettings();
  const initialParts = dateToJalaliParts(selectedDate);
  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month);

  const selectedKey = getDayKey(selectedDate);

  useEffect(() => {
    const parts = dateToJalaliParts(selectedDate);
    setViewYear(parts.year);
    setViewMonth(parts.month);
  }, [selectedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const gridDays = useMemo(
    () => getJalaliMonthGrid(viewYear, viewMonth, referenceDate),
    [viewYear, viewMonth, referenceDate]
  );

  const handleShift = (delta: number) => {
    const next = addJalaliMonths(viewYear, viewMonth, delta);
    setViewYear(next.year);
    setViewMonth(next.month);
  };

  return (
    <div className="rounded-2xl border border-desk-line bg-desk-surface/85 p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-desk-line pb-2">
        <button
          type="button"
          onClick={() => handleShift(-1)}
          aria-label={t.calendar.prevMonth}
          className="pressable inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-desk-line bg-desk-bg/65 text-desk-ink transition-colors hover:border-desk-line-strong hover:bg-desk-elevated"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
        <span
          dir="rtl"
          className="font-sans text-xs font-semibold text-desk-ink"
        >
          {getJalaliMonthTitle(viewYear, viewMonth)}
        </span>
        <button
          type="button"
          onClick={() => handleShift(1)}
          aria-label={t.calendar.nextMonth}
          className="pressable inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-desk-line bg-desk-bg/65 text-desk-ink transition-colors hover:border-desk-line-strong hover:bg-desk-elevated"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mb-1 grid grid-cols-7 gap-1">
        {WEEKDAY_SHORT_FA.map((label) => (
          <div
            key={label}
            className="py-1 text-center text-xs font-medium text-desk-muted"
          >
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {gridDays.map((day) => {
          const key = getDayKey(day.date);
          const isSelected = key === selectedKey;
          const tone = isSelected
            ? 'bg-accent font-bold text-accent-ink shadow-sm'
            : day.isToday
              ? 'bg-accent-soft/40 font-semibold text-desk-ink ring-1 ring-accent/50 hover:bg-accent-soft/65'
              : day.inCurrentMonth
                ? 'bg-desk-bg/50 text-desk-ink hover:bg-desk-elevated'
                : 'bg-transparent text-desk-muted/70 hover:bg-desk-elevated/50 hover:text-desk-muted';

          return (
            <button
              key={key}
              type="button"
              dir="rtl"
              aria-pressed={isSelected}
              aria-label={formatEventDayHeading(day.date)}
              onClick={() => {
                onSelectDate(day.date);
                if (!day.inCurrentMonth) {
                  setViewYear(day.jalaliYear);
                  setViewMonth(day.jalaliMonth);
                }
              }}
              className={`pressable font-sans flex min-h-10 items-center justify-center rounded-xl text-xs tabular-nums transition-colors ${tone}`}
            >
              {formatLocaleNumber(day.jalaliDay, 'fa')}
            </button>
          );
        })}
      </div>
    </div>
  );
}
