import { describe, expect, it } from 'vitest';
import {
  getDisplayClockTime,
  getNightTitle,
  isGraveyardHour,
  isThreeThirtyThree,
} from '@/lib/timeAtmosphere';

describe('timeAtmosphere', () => {
  it('detects the 3:33 AM whisper easter egg from live or preview clocks', () => {
    expect(isThreeThirtyThree(new Date(2026, 4, 10, 3, 33, 0))).toBe(true);
    expect(isThreeThirtyThree(new Date(2026, 4, 10, 3, 32, 59))).toBe(false);
    expect(isThreeThirtyThree(new Date(2026, 4, 10, 15, 33, 0))).toBe(false);
    expect(isThreeThirtyThree(new Date(2026, 4, 10, 12, 0, 0), 3.55)).toBe(true);
    expect(isThreeThirtyThree(new Date(2026, 4, 10, 12, 0, 0), 3.5)).toBe(false);
  });

  it('identifies graveyard hours (00:00–04:59)', () => {
    expect(isGraveyardHour(0)).toBe(true);
    expect(isGraveyardHour(4)).toBe(true);
    expect(isGraveyardHour(5)).toBe(false);
    expect(isGraveyardHour(23)).toBe(false);
  });

  it('assigns night titles from graveyard ratio and verified minutes', () => {
    expect(getNightTitle(0.8, 30)).toBe('daywalker'); // under 60m threshold
    expect(getNightTitle(0.05, 400)).toBe('daywalker');
    expect(getNightTitle(0.15, 120)).toBe('night_owl');
    expect(getNightTitle(0.35, 120)).toBe('insomniac');
    expect(getNightTitle(0.55, 150)).toBe('insomniac'); // needs >= 180m for phantom
    expect(getNightTitle(0.55, 240)).toBe('phantom_4am');
    expect(getNightTitle(65, 240)).toBe('phantom_4am'); // accepts 0–100 percentages
  });

  it('formats display clock time accurately for live and preview hours', () => {
    expect(getDisplayClockTime(new Date(), 3.55)).toEqual({
      hours: 3,
      minutes: 33,
      seconds: 0,
    });
    expect(getDisplayClockTime(new Date(2026, 4, 10, 23, 14, 59))).toEqual({
      hours: 23,
      minutes: 14,
      seconds: 59,
    });
  });
});
