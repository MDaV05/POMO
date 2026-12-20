import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Globe,
  Lock,
  Pencil,
  Play,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import {
  canStartFocusForEvent,
  formatEventTimeRange,
  getCalendarEventStatus,
  type CalendarEventStatus,
} from '@/lib/calendar';
import { interpolate } from '@/lib/i18n';
import { formatLocaleNumber } from '@/lib/dates';
import type { CalendarEventView } from '@/types/database';
import { formatCalendarError } from './calendarErrors';

export interface CalendarEventCardProps {
  event: CalendarEventView;
  nowMs: number;
  isAdmin?: boolean;
  onEdit: (event: CalendarEventView) => void;
  onStartFocus: (event: CalendarEventView) => void;
  onNotice: (message: string) => void;
}

const badgeClassByStatus: Record<CalendarEventStatus, string> = {
  live: 'inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent ring-1 ring-accent/40',
  upcoming:
    'inline-flex items-center gap-1.5 rounded-full border border-desk-line-strong bg-desk-elevated/70 px-2.5 py-0.5 text-xs font-medium text-desk-ink',
  ended:
    'inline-flex items-center gap-1.5 rounded-full border border-desk-line bg-desk-bg/45 px-2.5 py-0.5 text-xs font-medium text-desk-muted',
};

function statusLabel(
  t: ReturnType<typeof useSettings>['t'],
  status: CalendarEventStatus
): string {
  if (status === 'live') return t.calendar.statusLive;
  if (status === 'upcoming') return t.calendar.statusUpcoming;
  return t.calendar.statusEnded;
}

export function CalendarEventCard({
  event,
  nowMs,
  isAdmin = false,
  onEdit,
  onStartFocus,
  onNotice,
}: CalendarEventCardProps) {
  const { t } = useSettings();
  const {
    joinCalendarEvent,
    leaveCalendarEvent,
    deleteCalendarEvent,
  } = useStudyLive();

  const [busyAction, setBusyAction] = useState<
    'join' | 'leave' | 'delete' | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const status = getCalendarEventStatus(event.starts_at, event.ends_at, nowMs);
  const isEnded = status === 'ended';
  const isJoined = event.is_joined || event.is_owner;
  const canEdit = event.is_owner;
  const canDelete = event.is_owner || (isAdmin && event.is_public);
  const eligibility = canStartFocusForEvent(event, nowMs, isJoined);

  const focusHint = !isEnded
    ? !isJoined
      ? t.calendar.joinRequired
      : !eligibility.allowed
        ? eligibility.reason === 'too_early'
          ? t.calendar.tooEarly
          : eligibility.reason === 'ended'
            ? t.calendar.ended
            : t.calendar.eventUnavailable
        : null
    : null;

  const runAction = async (
    action: 'join' | 'leave' | 'delete',
    request: () => Promise<{ error: string | null }>,
    fallback: string,
    successNotice?: string
  ) => {
    if (busyAction) return;
    setActionError(null);
    setBusyAction(action);
    try {
      const { error } = await request();
      if (error) {
        setActionError(formatCalendarError(error, fallback, t));
        return;
      }
      if (action === 'delete') {
        setConfirmDelete(false);
      }
      if (successNotice) {
        onNotice(successNotice);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setActionError(formatCalendarError(message, fallback, t));
    } finally {
      setBusyAction(null);
    }
  };

  const participantCountLabel = interpolate(t.calendar.participantCount, {
    count: formatLocaleNumber(event.participant_count, 'fa'),
  });

  return (
    <article
      className="flex flex-col gap-3 rounded-2xl border border-desk-line bg-desk-surface/85 p-4 text-desk-ink transition-colors hover:border-desk-line-strong"
      aria-label={event.title}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={badgeClassByStatus[status]}>
          {status === 'live' && (
            <span
              className="size-1.5 animate-pulse-soft rounded-full bg-accent"
              aria-hidden="true"
            />
          )}
          {statusLabel(t, status)}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-desk-line bg-desk-bg/50 px-2.5 py-0.5 text-xs text-desk-muted">
          {event.is_public ? (
            <Globe className="size-3 shrink-0" aria-hidden="true" />
          ) : (
            <Lock className="size-3 shrink-0" aria-hidden="true" />
          )}
          <span>
            {event.is_public ? t.calendar.publicBadge : t.calendar.privateBadge}
          </span>
        </span>
        {event.is_owner && (
          <span className="inline-flex items-center rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
            {t.calendar.ownerBadge}
          </span>
        )}
        {!event.is_owner && event.is_joined && (
          <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
            <Check className="size-3 shrink-0" aria-hidden="true" />
            <span>{t.calendar.joinedBadge}</span>
          </span>
        )}
      </div>

      <div className="space-y-1.5">
        <h3 className="font-display-tight text-base font-bold break-words text-desk-ink">
          {event.title}
        </h3>
        <p className="flex items-start gap-1.5 text-xs text-desk-ink/90">
          <Clock
            className="mt-0.5 size-3.5 shrink-0 text-desk-muted"
            aria-hidden="true"
          />
          <span dir="rtl" className="tabular-nums">
            {formatEventTimeRange(event.starts_at, event.ends_at)}
          </span>
        </p>

        {(event.lesson_id || event.subject_id) && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {event.lesson_code && (
              <span
                dir="ltr"
                className="font-telemetry rounded-lg border border-desk-line-strong bg-desk-bg/60 px-2 py-0.5 text-xs text-desk-ink"
              >
                {event.lesson_code}
              </span>
            )}
            {event.lesson_title && (
              <span className="break-words text-desk-muted">
                {event.lesson_title}
              </span>
            )}
            {event.subject_title && (
              <>
                <span className="text-desk-line-strong" aria-hidden="true">
                  /
                </span>
                <span className="break-words text-desk-muted">
                  {event.subject_title}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {event.notes && (
        <p className="border-s-2 border-accent/40 ps-3 text-xs leading-relaxed break-words whitespace-pre-wrap text-desk-muted">
          {event.notes}
        </p>
      )}

      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div className="min-w-0 rounded-xl border border-desk-line bg-desk-bg/50 p-2.5">
          <dt className="flex items-center gap-1 leading-tight text-desk-muted">
            <Users className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t.calendar.participants}</span>
          </dt>
          <dd
            className="mt-1 text-sm font-semibold tabular-nums text-desk-ink"
            title={participantCountLabel}
          >
            {formatLocaleNumber(event.participant_count, 'fa')}
          </dd>
        </div>
        <div className="min-w-0 rounded-xl border border-desk-line bg-desk-bg/50 p-2.5">
          <dt className="truncate leading-tight text-desk-muted">
            {t.calendar.scheduledMinutes}
          </dt>
          <dd className="mt-1 text-sm font-semibold tabular-nums text-desk-ink">
            {formatLocaleNumber(event.scheduled_minutes, 'fa')}{' '}
            <span className="text-xs font-normal text-desk-muted">دقیقه</span>
          </dd>
        </div>
        <div className="min-w-0 rounded-xl border border-desk-line bg-desk-bg/50 p-2.5">
          <dt className="truncate leading-tight text-desk-muted">
            {t.calendar.totalCredited}
          </dt>
          <dd className="mt-1 text-sm font-semibold tabular-nums text-desk-ink">
            {formatLocaleNumber(event.total_credited_minutes, 'fa')}{' '}
            <span className="text-xs font-normal text-desk-muted">دقیقه</span>
          </dd>
        </div>
      </dl>

      {event.participants.length > 0 && (
        <ul
          className="flex flex-wrap gap-1.5"
          aria-label={t.calendar.participants}
        >
          {event.participants.map((participant) => (
            <li
              key={participant.user_id}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-desk-line bg-desk-elevated/60 px-2.5 py-0.5 text-xs text-desk-muted"
            >
              <span className="truncate text-desk-ink">
                {participant.display_name}
              </span>
              {participant.is_creator && (
                <span className="shrink-0">· {t.calendar.ownerBadge}</span>
              )}
              {participant.credited_minutes > 0 && (
                <span className="shrink-0 tabular-nums">
                  · {formatLocaleNumber(participant.credited_minutes, 'fa')} دقیقه
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {actionError && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-accent/45 bg-accent-soft px-3 py-2 text-xs text-desk-ink"
        >
          <AlertTriangle
            className="mt-0.5 size-3.5 shrink-0 text-accent"
            aria-hidden="true"
          />
          <span className="break-words">{actionError}</span>
        </p>
      )}

      {focusHint && !isEnded && (
        <p className="border-s-2 border-desk-line-strong ps-2.5 text-xs text-desk-muted">
          {focusHint}
        </p>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-desk-line pt-3">
        {!isEnded && isJoined && (
          <button
            type="button"
            disabled={!eligibility.allowed || busyAction !== null}
            onClick={() => onStartFocus(event)}
            title={
              eligibility.allowed ? t.calendar.startFocus : (focusHint ?? undefined)
            }
            className="pressable inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-accent-ink transition-all hover:brightness-105 disabled:opacity-45"
          >
            <Play className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t.calendar.startFocus}</span>
          </button>
        )}

        {!isEnded && !event.is_owner && !isJoined && (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void runAction(
                'join',
                () => joinCalendarEvent(event.id),
                t.calendar.errJoin,
                t.calendar.joinedNotice
              )
            }
            className="pressable inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-accent-ink transition-all hover:brightness-105 disabled:opacity-45"
          >
            <Check className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{busyAction === 'join' ? '…' : t.calendar.join}</span>
          </button>
        )}

        {!isEnded && !event.is_owner && isJoined && (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void runAction(
                'leave',
                () => leaveCalendarEvent(event.id),
                t.calendar.errLeave,
                t.calendar.leftNotice
              )
            }
            className="pressable inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-desk-line-strong bg-desk-bg/55 px-3 text-xs font-medium text-desk-ink transition-colors hover:bg-desk-elevated disabled:opacity-45"
          >
            <X className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{busyAction === 'leave' ? '…' : t.calendar.leave}</span>
          </button>
        )}

        {canEdit && (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => onEdit(event)}
            className="pressable inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-desk-line-strong bg-desk-bg/55 px-3 text-xs font-medium text-desk-ink transition-colors hover:bg-desk-elevated disabled:opacity-45"
          >
            <Pencil className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t.app.edit}</span>
          </button>
        )}

        {canDelete &&
          (confirmDelete ? (
            <div
              role="group"
              aria-label={t.calendar.confirmDelete}
              className="flex flex-wrap items-center gap-1.5 rounded-xl border border-accent/45 bg-accent-soft/65 p-1.5"
            >
              <span className="px-1.5 text-xs font-medium text-desk-ink">
                {t.calendar.confirmDelete}
              </span>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  void runAction(
                    'delete',
                    () => deleteCalendarEvent(event.id),
                    t.calendar.errDelete,
                    t.calendar.deletedNotice
                  )
                }
                className="pressable min-h-10 rounded-lg bg-accent px-3 text-xs font-semibold text-accent-ink hover:brightness-105 disabled:opacity-45"
              >
                {busyAction === 'delete' ? '…' : t.app.confirm}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => setConfirmDelete(false)}
                className="pressable min-h-10 rounded-lg border border-desk-line-strong bg-desk-bg/65 px-3 text-xs text-desk-muted transition-colors hover:bg-desk-elevated hover:text-desk-ink disabled:opacity-45"
              >
                {t.app.cancel}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => setConfirmDelete(true)}
              className="pressable inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-desk-line bg-desk-bg/45 px-3 text-xs font-medium text-desk-muted transition-colors hover:border-desk-line-strong hover:bg-desk-elevated hover:text-desk-ink disabled:opacity-45"
            >
              <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t.app.delete}</span>
            </button>
          ))}
      </div>
    </article>
  );
}
