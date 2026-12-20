import { z } from 'zod';
import type { RoastTriggerKind } from '@/lib/i18n';

export const NOTIFICATION_PREFS_VERSION = 1 as const;
export const MAX_CUSTOM_MESSAGES = 12;
export const MAX_CUSTOM_MESSAGE_LENGTH = 280;
export const MAX_CUSTOM_RULES = 20;
export const MAX_RULE_TITLE_LENGTH = 60;
export const MAX_RULE_MESSAGE_LENGTH = 280;
export const CUSTOM_RULE_WINDOW_MINUTES = 60;
export const MIN_COOLDOWN_MINUTES = 5;
export const MAX_COOLDOWN_MINUTES = 1440;

export const ROAST_TRIGGER_KINDS: RoastTriggerKind[] = [
  'calendar_event_due',
  'exam_behind_pace',
  'rank_shame',
  'peers_studying_now',
  'inactivity_afk',
];

export const THRESHOLD_SPECS: Partial<
  Record<RoastTriggerKind, { min: number; max: number; defaultValue: number }>
> = {
  calendar_event_due: { min: 1, max: 120, defaultValue: 15 },
  exam_behind_pace: { min: 1, max: 60, defaultValue: 14 },
  inactivity_afk: { min: 1, max: 168, defaultValue: 18 },
};

export const TRIGGER_VARIABLE_TOKENS: Record<
  RoastTriggerKind | 'custom_rule',
  string[]
> = {
  calendar_event_due: ['event', 'minutes', 'status'],
  exam_behind_pace: ['lesson', 'days', 'pages', 'pace'],
  rank_shame: ['rank', 'total', 'above', 'leader', 'gap', 'leader_gap'],
  peers_studying_now: ['peer', 'count'],
  inactivity_afk: ['hours', 'afk'],
  custom_rule: ['lesson', 'days', 'pages', 'name'],
};

/** Saturday-first JS Date.getDay() ordering matching the Persian week. */
export const PERSIAN_WEEKDAY_ORDER: number[] = [6, 0, 1, 2, 3, 4, 5];

export type NotificationMessageMode = 'default' | 'mix' | 'replace';

export interface QuietHoursPrefs {
  enabled: boolean;
  start: string; // HH:MM
  end: string; // HH:MM
}

export interface TriggerPreference {
  enabled: boolean;
  cooldownMinutes: number;
  threshold?: number;
  messageMode: NotificationMessageMode;
  customMessages: string[];
}

export interface CustomReminderRule {
  id: string;
  enabled: boolean;
  title: string;
  message: string;
  time: string; // HH:MM
  days: number[]; // JS getDay() values 0..6
  lessonId: string | null;
}

export interface NotificationPrefs {
  version: typeof NOTIFICATION_PREFS_VERSION;
  suppressWhileStudying: boolean;
  quietHours: QuietHoursPrefs;
  triggers: Record<RoastTriggerKind, TriggerPreference>;
  customRules: CustomReminderRule[];
}

const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DEFAULT_TRIGGER_COOLDOWNS_MINUTES: Record<RoastTriggerKind, number> = {
  calendar_event_due: 30,
  exam_behind_pace: 240,
  rank_shame: 240,
  peers_studying_now: 240,
  inactivity_afk: 240,
};

export function createDefaultTriggerPreference(
  kind: RoastTriggerKind
): TriggerPreference {
  const spec = THRESHOLD_SPECS[kind];
  const base: TriggerPreference = {
    enabled: true,
    cooldownMinutes: DEFAULT_TRIGGER_COOLDOWNS_MINUTES[kind],
    messageMode: 'default',
    customMessages: [],
  };
  if (spec) {
    base.threshold = spec.defaultValue;
  }
  return base;
}

export function createDefaultNotificationPrefs(): NotificationPrefs {
  return {
    version: NOTIFICATION_PREFS_VERSION,
    suppressWhileStudying: true,
    quietHours: {
      enabled: false,
      start: '01:00',
      end: '07:00',
    },
    triggers: {
      calendar_event_due: createDefaultTriggerPreference('calendar_event_due'),
      exam_behind_pace: createDefaultTriggerPreference('exam_behind_pace'),
      rank_shame: createDefaultTriggerPreference('rank_shame'),
      peers_studying_now: createDefaultTriggerPreference('peers_studying_now'),
      inactivity_afk: createDefaultTriggerPreference('inactivity_afk'),
    },
    customRules: [],
  };
}

const timeSchema = z.string().regex(TIME_HHMM_REGEX);

const customRuleSchema = z.object({
  id: z.string().trim().min(1).max(80),
  enabled: z.boolean(),
  title: z.string().trim().min(1).max(MAX_RULE_TITLE_LENGTH),
  message: z.string().trim().min(1).max(MAX_RULE_MESSAGE_LENGTH),
  time: timeSchema,
  days: z
    .array(z.number().int().min(0).max(6))
    .min(1)
    .max(7)
    .transform((days) => Array.from(new Set(days)).sort((a, b) => a - b)),
  lessonId: z.string().trim().min(1).nullable(),
});

function buildTriggerSchema(kind: RoastTriggerKind) {
  const spec = THRESHOLD_SPECS[kind];
  return z.object({
    enabled: z.boolean(),
    cooldownMinutes: z
      .number()
      .int()
      .min(MIN_COOLDOWN_MINUTES)
      .max(MAX_COOLDOWN_MINUTES),
    threshold: spec
      ? z.number().int().min(spec.min).max(spec.max).optional()
      : z.undefined().optional(),
    messageMode: z.enum(['default', 'mix', 'replace']),
    customMessages: z
      .array(z.string().trim().min(1).max(MAX_CUSTOM_MESSAGE_LENGTH))
      .max(MAX_CUSTOM_MESSAGES),
  });
}

export const notificationPrefsSchema = z.object({
  version: z.literal(NOTIFICATION_PREFS_VERSION),
  suppressWhileStudying: z.boolean(),
  quietHours: z.object({
    enabled: z.boolean(),
    start: timeSchema,
    end: timeSchema,
  }),
  triggers: z.object({
    calendar_event_due: buildTriggerSchema('calendar_event_due'),
    exam_behind_pace: buildTriggerSchema('exam_behind_pace'),
    rank_shame: buildTriggerSchema('rank_shame'),
    peers_studying_now: buildTriggerSchema('peers_studying_now'),
    inactivity_afk: buildTriggerSchema('inactivity_afk'),
  }),
  customRules: z.array(customRuleSchema).max(MAX_CUSTOM_RULES),
});

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function normalizeTimeString(value: unknown, fallback: string): string {
  if (typeof value === 'string' && TIME_HHMM_REGEX.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

function normalizeMessageMode(value: unknown): NotificationMessageMode {
  if (value === 'mix' || value === 'replace' || value === 'default') {
    return value;
  }
  return 'default';
}

function normalizeCustomMessages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean) continue;
    out.push(clean.slice(0, MAX_CUSTOM_MESSAGE_LENGTH));
    if (out.length >= MAX_CUSTOM_MESSAGES) break;
  }
  return out;
}

/**
 * Safely merges partial/legacy JSONB rows from Supabase with current defaults.
 */
export function normalizeNotificationPrefs(raw: unknown): NotificationPrefs {
  const defaults = createDefaultNotificationPrefs();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }

  const obj = raw as Record<string, unknown>;
  const quietRaw =
    obj.quietHours && typeof obj.quietHours === 'object' && !Array.isArray(obj.quietHours)
      ? (obj.quietHours as Record<string, unknown>)
      : {};
  const triggersRaw =
    obj.triggers && typeof obj.triggers === 'object' && !Array.isArray(obj.triggers)
      ? (obj.triggers as Record<string, unknown>)
      : {};

  const triggers = { ...defaults.triggers };
  for (const kind of ROAST_TRIGGER_KINDS) {
    const def = defaults.triggers[kind];
    const tRaw = triggersRaw[kind];
    if (!tRaw || typeof tRaw !== 'object' || Array.isArray(tRaw)) continue;
    const rec = tRaw as Record<string, unknown>;
    const spec = THRESHOLD_SPECS[kind];
    triggers[kind] = {
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : def.enabled,
      cooldownMinutes: clampInt(
        rec.cooldownMinutes,
        MIN_COOLDOWN_MINUTES,
        MAX_COOLDOWN_MINUTES,
        def.cooldownMinutes
      ),
      ...(spec
        ? {
            threshold: clampInt(
              rec.threshold,
              spec.min,
              spec.max,
              spec.defaultValue
            ),
          }
        : {}),
      messageMode: normalizeMessageMode(rec.messageMode),
      customMessages: normalizeCustomMessages(rec.customMessages),
    };
  }

  const customRules: CustomReminderRule[] = [];
  if (Array.isArray(obj.customRules)) {
    for (const item of obj.customRules) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const id = typeof rec.id === 'string' ? rec.id.trim() : '';
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      const message = typeof rec.message === 'string' ? rec.message.trim() : '';
      const time = normalizeTimeString(rec.time, '');
      const rawDays = Array.isArray(rec.days) ? rec.days : [];
      const days = Array.from(
        new Set(
          rawDays.filter(
            (d): d is number =>
              typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6
          )
        )
      ).sort((a, b) => a - b);

      if (!id || !title || !message || !time || days.length === 0) continue;

      customRules.push({
        id: id.slice(0, 80),
        enabled: typeof rec.enabled === 'boolean' ? rec.enabled : true,
        title: title.slice(0, MAX_RULE_TITLE_LENGTH),
        message: message.slice(0, MAX_RULE_MESSAGE_LENGTH),
        time,
        days,
        lessonId:
          typeof rec.lessonId === 'string' && rec.lessonId.trim()
            ? rec.lessonId.trim()
            : null,
      });
      if (customRules.length >= MAX_CUSTOM_RULES) break;
    }
  }

  return {
    version: NOTIFICATION_PREFS_VERSION,
    suppressWhileStudying:
      typeof obj.suppressWhileStudying === 'boolean'
        ? obj.suppressWhileStudying
        : defaults.suppressWhileStudying,
    quietHours: {
      enabled:
        typeof quietRaw.enabled === 'boolean'
          ? quietRaw.enabled
          : defaults.quietHours.enabled,
      start: normalizeTimeString(quietRaw.start, defaults.quietHours.start),
      end: normalizeTimeString(quietRaw.end, defaults.quietHours.end),
    },
    triggers,
    customRules,
  };
}

export function validateNotificationPrefs(
  prefs: NotificationPrefs
): { ok: true; data: NotificationPrefs } | { ok: false; issuePath: string } {
  const parsed = notificationPrefsSchema.safeParse(prefs);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      issuePath: first ? first.path.join('.') : 'prefs',
    };
  }
  return { ok: true, data: parsed.data };
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const match = TIME_HHMM_REGEX.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Checks whether local `now` falls inside `quietHours` ([start, end)).
 * Supports overnight wrap (e.g. 23:00 → 07:00). Equal start/end means inactive.
 */
export function isWithinQuietHours(
  now: Date,
  quietHours: QuietHoursPrefs
): boolean {
  if (!quietHours.enabled) return false;
  const startMin = parseTimeToMinutes(quietHours.start);
  const endMin = parseTimeToMinutes(quietHours.end);
  if (startMin === null || endMin === null || startMin === endMin) return false;

  const curMin = now.getHours() * 60 + now.getMinutes();
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  // Overnight wrap
  return curMin >= startMin || curMin < endMin;
}

export function formatLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Matches a custom rule if `now` is within `[scheduled, scheduled + 60m)`
 * in local time, including midnight wrap (e.g. 23:30 rule checked at 00:10).
 */
export function matchesCustomRuleWindow(
  rule: CustomReminderRule,
  now: Date,
  windowMinutes: number = CUSTOM_RULE_WINDOW_MINUTES
): { matches: boolean; dayKey: string } {
  const todayKey = formatLocalDayKey(now);
  if (!rule.enabled || rule.days.length === 0) {
    return { matches: false, dayKey: todayKey };
  }
  const scheduledMin = parseTimeToMinutes(rule.time);
  if (scheduledMin === null) {
    return { matches: false, dayKey: todayKey };
  }

  const curMin = now.getHours() * 60 + now.getMinutes();
  const endMin = scheduledMin + windowMinutes;

  if (
    rule.days.includes(now.getDay()) &&
    curMin >= scheduledMin &&
    curMin < Math.min(endMin, 1440)
  ) {
    return { matches: true, dayKey: todayKey };
  }

  // Handle overnight catch-up window crossing midnight
  if (endMin > 1440) {
    const wrappedEnd = endMin - 1440;
    const yesterday = new Date(now.getTime());
    yesterday.setDate(yesterday.getDate() - 1);
    if (rule.days.includes(yesterday.getDay()) && curMin < wrappedEnd) {
      return { matches: true, dayKey: formatLocalDayKey(yesterday) };
    }
  }

  return { matches: false, dayKey: todayKey };
}

/** Replaces `{token}` placeholders present in `values`, leaving unknown tokens intact. */
export function interpolateNotificationTemplate(
  template: string,
  values: Record<string, string>
): string {
  return template.replace(/\{([a-z_]+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key] : match
  );
}

export function createCustomRuleId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `rule-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
