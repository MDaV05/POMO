import { z } from 'zod';
import { normalizeDigits } from '@/lib/dates';
import { stripBidiControls } from '@/lib/i18n';

export const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;
export const INVITE_CODE_MAX_LENGTH = 64;

/** Normalizes and validates POMO usernames (`a-z`, `0-9`, `_`, 3–20 chars). */
export const usernameSchema = z
  .string()
  .transform((val) => normalizeDigits(val).trim().toLowerCase())
  .refine((val) => USERNAME_REGEX.test(val), {
    message: 'نام کاربری باید ۳ تا ۲۰ حرف کوچک انگلیسی، عدد یا خط زیر (_) باشد.',
  });

export const passwordSchema = z
  .string()
  .min(6, 'رمز عبور باید حداقل ۶ کاراکتر باشد.')
  .max(128, 'رمز عبور بیش از حد طولانی است.');

/** Signup-only invite code (normalized uppercase, trimmed, no whitespace). */
export const inviteCodeSchema = z
  .string()
  .transform((val) => normalizeDigits(val).trim().toUpperCase())
  .refine((val) => !/\s/.test(val), {
    message: 'کد دعوت نباید شامل فاصله باشد.',
  })
  .refine((val) => val.length >= 4 && val.length <= INVITE_CODE_MAX_LENGTH, {
    message: 'کد دعوت باید بین ۴ تا ۶۴ کاراکتر باشد.',
  });

export const displayNameSchema = z
  .string()
  .transform((val) => stripBidiControls(val).trim())
  .refine((val) => val.length >= 1 && val.length <= 40, {
    message: 'نام نمایشی باید بین ۱ تا ۴۰ کاراکتر باشد.',
  });

export const signInSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
});

export const signUpSchema = z.object({
  username: usernameSchema,
  displayName: displayNameSchema,
  password: passwordSchema,
  inviteCode: inviteCodeSchema,
});

/** Parses Persian/Arabic/ASCII integer input cleanly before bounds checks. */
export const pageCountInputSchema = z
  .union([z.string(), z.number()])
  .transform((val) => {
    if (typeof val === 'number') return val;
    const normalized = normalizeDigits(val).trim();
    if (!/^\d+$/.test(normalized)) return Number.NaN;
    return Number.parseInt(normalized, 10);
  })
  .refine((val) => Number.isInteger(val) && val >= 0 && val <= 5000, {
    message: 'تعداد صفحه باید عددی صحیح بین ۰ تا ۵۰۰۰ باشد.',
  });

export const totalPagesSchema = pageCountInputSchema.refine(
  (val) => val >= 1 && val <= 5000,
  { message: 'کل صفحات باید بین ۱ تا ۵۰۰۰ باشد.' }
);

export const lessonCodeSchema = z
  .string()
  .optional()
  .transform((val) =>
    normalizeDigits(stripBidiControls(val ?? '')).trim().toUpperCase()
  )
  .refine((val) => val.length <= 8, {
    message: 'کد درس نباید بیشتر از ۸ کاراکتر باشد.',
  });

export const lessonTitleSchema = z
  .string()
  .transform((val) => stripBidiControls(val).trim())
  .refine((val) => val.length >= 1 && val.length <= 80, {
    message: 'نام درس باید بین ۱ تا ۸۰ کاراکتر باشد.',
  });

export const examTimestampSchema = z
  .string()
  .nullable()
  .optional()
  .transform((val) => {
    if (!val || val.trim() === '') return null;
    return val.trim();
  })
  .refine(
    (val) => {
      if (val === null) return true;
      const ms = Date.parse(val);
      return Number.isFinite(ms);
    },
    { message: 'تاریخ و ساعت امتحان معتبر نیست.' }
  );

export const lessonFormSchema = z.object({
  title: lessonTitleSchema,
  code: lessonCodeSchema,
  is_shared: z.boolean().default(false),
  exam_at: examTimestampSchema,
});

export const subjectFormSchema = z.object({
  title: z
    .string()
    .transform((val) => stripBidiControls(val).trim())
    .refine((val) => val.length >= 1 && val.length <= 120, {
      message: 'عنوان سرفصل باید بین ۱ تا ۱۲۰ کاراکتر باشد.',
    }),
  total_pages: totalPagesSchema,
});

export const pomodoroMinutesSchema = z
  .union([z.string(), z.number()])
  .transform((val) => {
    if (typeof val === 'number') return val;
    const normalized = normalizeDigits(val).trim();
    if (!/^\d+$/.test(normalized)) return Number.NaN;
    return Number.parseInt(normalized, 10);
  })
  .refine((val) => Number.isInteger(val) && val >= 1 && val <= 180, {
    message: 'مدت جلسه باید بین ۱ تا ۱۸۰ دقیقه باشد.',
  });

export const pulseCodeSchema = z
  .string()
  .transform((val) => normalizeDigits(val).trim().toUpperCase())
  .refine((val) => /^[A-Z2-9]{3}$/.test(val), {
    message: 'کد ۳ کاراکتری تایید حضور را وارد کنید.',
  });

export const calendarEventTitleSchema = z
  .string()
  .transform((value) => stripBidiControls(value).trim())
  .refine((value) => value.length >= 1 && value.length <= 80, {
    message: 'عنوان برنامه باید بین ۱ تا ۸۰ کاراکتر باشد.',
  });

export const calendarNotesSchema = z
  .string()
  .nullable()
  .optional()
  .transform((value) => {
    const trimmed = stripBidiControls(value ?? '').trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine((value) => value === null || value.length <= 280, {
    message: 'یادداشت نمی‌تواند بیشتر از ۲۸۰ کاراکتر باشد.',
  });

const calendarDateSchema = z
  .union([z.string(), z.date()])
  .transform((value, ctx) => {
    const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    if (!Number.isFinite(date.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'تاریخ و ساعت معتبر الزامی است.',
      });
      return z.NEVER;
    }
    return date.toISOString();
  });

const optionalIdSchema = z
  .string()
  .nullable()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim() ?? '';
    return trimmed.length > 0 ? trimmed : null;
  });

export const calendarEventFormSchema = z
  .object({
    title: calendarEventTitleSchema,
    notes: calendarNotesSchema,
    starts_at: calendarDateSchema,
    ends_at: calendarDateSchema,
    is_public: z.boolean().default(false),
    lesson_id: optionalIdSchema,
    subject_id: optionalIdSchema,
  })
  .superRefine((value, ctx) => {
    const durationMs = Date.parse(value.ends_at) - Date.parse(value.starts_at);
    if (durationMs <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ends_at'],
        message: 'زمان پایان باید بعد از زمان شروع باشد.',
      });
    } else if (durationMs < 15 * 60_000 || durationMs > 12 * 60 * 60_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ends_at'],
        message: 'مدت برنامه باید بین ۱۵ دقیقه تا ۱۲ ساعت باشد.',
      });
    }
    if (value.subject_id && !value.lesson_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subject_id'],
        message: 'برای انتخاب سرفصل ابتدا درس را مشخص کنید.',
      });
    }
  });

export type CalendarEventFormInput = z.input<typeof calendarEventFormSchema>;
export type CalendarEventFormData = z.output<typeof calendarEventFormSchema>;
