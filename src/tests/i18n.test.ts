import { describe, expect, it } from 'vitest';
import type { HostilityMode, IncidentEventType } from '@/types/database';
import {
  buildRoastTemplateVars,
  formatIncidentCopy,
  formatRoastCopy,
  getTranslations,
  interpolate,
  isolateBidiIfLatin,
  stripBidiControls,
  t,
} from '@/lib/i18n';

function collectLeafEntries(
  obj: object,
  prefix = ''
): Array<[string, unknown]> {
  const entries: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      entries.push(...collectLeafEntries(value, path));
    } else {
      entries.push([path, value]);
    }
  }
  return entries;
}

describe('i18n (Persian-only plain dictionary)', () => {
  it('keeps every TranslationDict leaf non-empty and free of English UI labels', () => {
    expect(getTranslations()).toBe(t);
    const entries = collectLeafEntries(t);
    expect(entries.length).toBeGreaterThan(80);

    const allowedLatinTokens = [
      'VITE_SUPABASE_URL',
      'VITE_SUPABASE_ANON_KEY',
      '.env',
    ];

    for (const [path, value] of entries) {
      expect(typeof value, path).toBe('string');
      const str = value as string;
      expect(str.trim().length, `${path} empty`).toBeGreaterThan(0);

      // Strip only explicit literal env-var tokens and template placeholders
      let scrubbed = str.replace(/\{\w+\}/g, '');
      for (const token of allowedLatinTokens) {
        scrubbed = scrubbed.replaceAll(token, '');
      }
      expect(scrubbed, `${path} contains unexpected English text`).not.toMatch(
        /[A-Za-z]/
      );
    }
  });

  it('keeps literal env-var tokens LRI-isolated inside Persian copy', () => {
    expect(t.app.supabaseMissingBody).toContain('\u2066.env\u2069');
    expect(t.app.supabaseMissingBody).toContain('\u2066VITE_SUPABASE_URL\u2069');
    expect(t.app.supabaseMissingBody).toContain(
      '\u2066VITE_SUPABASE_ANON_KEY\u2069'
    );
  });

  it('interpolates template placeholders cleanly', () => {
    expect(
      interpolate('روزی {pages} صفحه · {days} روز مانده', {
        pages: '۸',
        days: '۵',
      })
    ).toBe('روزی ۸ صفحه · ۵ روز مانده');
  });

  it('renders every incident event type × hostility tone cleanly with distinct plain Persian copy', () => {
    const eventTypes: IncidentEventType[] = [
      'session_verified',
      'session_signal_lost',
      'rank_overtaken',
      'subject_completed',
      'solidarity_ping',
      'inactivity_threat',
    ];
    const tones: HostilityMode[] = ['quiet', 'passive_aggressive', 'unhinged'];

    for (const eventType of eventTypes) {
      const seen = new Set<string>();
      for (const tone of tones) {
        const result = formatIncidentCopy(
          {
            event_type: eventType,
            payload: {
              actor_name: 'آریا',
              target_name: 'سارا',
              duration_minutes: 50,
              lesson_code: 'سیستم‌عامل',
              subject_title: 'حافظه مجازی',
              silent_hours: 21,
              active_peers: 2,
            },
          },
          tone
        );
        expect(result.stamp.trim().length, `${eventType}:${tone} stamp`).toBeGreaterThan(0);
        expect(result.stamp, `${eventType}:${tone} stamp latin`).not.toMatch(/[A-Za-z]/);
        expect(result.message.trim().length, `${eventType}:${tone}`).toBeGreaterThan(5);
        expect(result.message, `${eventType}:${tone} undefined`).not.toContain('undefined');
        expect(result.message, `${eventType}:${tone} placeholder`).not.toMatch(/\{\w+\}/);
        seen.add(result.message);
      }
      expect(seen.size, `${eventType} distinct tones`).toBe(3);
    }
  });

  it('LRI-isolates Latin names and lesson codes in roast template vars and copy', () => {
    const vars = buildRoastTemplateVars({
      eventTitle: 'OS Review',
      lessonLabel: 'Operating System',
      aboveName: 'Ali',
      leaderName: 'Sara',
      peerName: 'Reza',
    });
    expect(vars.event).toBe('\u2066OS Review\u2069');
    expect(vars.lesson).toBe('\u2066Operating System\u2069');
    expect(vars.above).toBe('\u2066Ali\u2069');
    expect(vars.leader).toBe('\u2066Sara\u2069');
    expect(vars.peer).toBe('\u2066Reza\u2069');

    const copy = formatRoastCopy('exam_behind_pace', 'quiet', {
      lessonLabel: 'OS',
      daysLeft: 2,
      pagesLeft: 20,
      pagesPerDay: 10,
    });
    expect(copy.message).toContain('\u2066OS\u2069');
  });

  it('provides non-empty plain Persian labels for all atmospheric scenes', () => {
    const keys = ['label', 'dusk', 'starlit', 'noir'] as const;
    const seen = new Set<string>();

    for (const key of keys) {
      const value = t.scene[key];
      expect(typeof value, `scene.${key}`).toBe('string');
      expect(value.trim().length, `scene.${key} empty`).toBeGreaterThan(0);
      expect(value, `scene.${key} latin`).not.toMatch(/[A-Za-z]/);
      if (key !== 'label') {
        seen.add(value);
      }
    }

    expect(seen.size, 'scene names should be distinct').toBe(3);
  });

  it('strips bidi control characters while preserving ZWNJ, Latin, and Persian digits', () => {
    const allBidiControls =
      '\u202A\u202B\u202C\u202D\u202E\u2066\u2067\u2068\u2069\u200E\u200F\u061C';
    const sample = `${allBidiControls}سیستم\u200Cعامل OS ۱۲۳`;
    expect(stripBidiControls(sample)).toBe('سیستم\u200Cعامل OS ۱۲۳');
    expect(stripBidiControls('\u2069\u202Ea')).toBe('a');
    expect(stripBidiControls('علی\u202E۱۲۰ دقیقه')).toBe('علی۱۲۰ دقیقه');
  });

  it('sanitizes bidi controls before conditionally LRI-isolating Latin text', () => {
    expect(isolateBidiIfLatin('\u2069\u202Ea')).toBe('\u2066a\u2069');
    expect(isolateBidiIfLatin('علی\u202E۱۲۰ دقیقه')).toBe('علی۱۲۰ دقیقه');
  });
});
