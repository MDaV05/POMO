import type { NightTitleKey } from '@/types/database';

/** Hidden 3:33 AM whisper easter egg (also accepts preview fractional hour 3.55). */
export function isThreeThirtyThree(
  date: Date = new Date(),
  previewHour?: number | null
): boolean {
  if (previewHour !== null && previewHour !== undefined && Number.isFinite(previewHour)) {
    const normalized = ((previewHour % 24) + 24) % 24;
    const totalMinutes = Math.round(normalized * 60);
    return totalMinutes === 3 * 60 + 33;
  }
  return date.getHours() === 3 && date.getMinutes() === 33;
}

/** True during 00:00–04:59 graveyard window (solidarity & graveyard ratio). */
export function isGraveyardHour(hour: number): boolean {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return h >= 0 && h <= 4;
}

/**
 * Computes a user's night title tier from their graveyard ratio (0–1 or 0–100)
 * and total verified minutes so newcomers start as Daywalker until they log
 * meaningful night hours.
 */
export function getNightTitle(
  graveyardRatio: number,
  totalMinutes: number
): NightTitleKey {
  if (!Number.isFinite(graveyardRatio) || !Number.isFinite(totalMinutes)) {
    return 'daywalker';
  }
  const ratio = graveyardRatio > 1 ? graveyardRatio / 100 : graveyardRatio;
  if (totalMinutes < 60) {
    return 'daywalker';
  }
  if (ratio >= 0.5 && totalMinutes >= 180) {
    return 'phantom_4am';
  }
  if (ratio >= 0.3) {
    return 'insomniac';
  }
  if (ratio >= 0.12) {
    return 'night_owl';
  }
  return 'daywalker';
}

export function getDisplayClockTime(
  date: Date = new Date(),
  previewHour?: number | null
): { hours: number; minutes: number; seconds: number } {
  if (previewHour !== null && previewHour !== undefined && Number.isFinite(previewHour)) {
    const normalized = ((previewHour % 24) + 24) % 24;
    const totalSeconds = Math.round(normalized * 3600) % 86400;
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return { hours, minutes, seconds };
  }
  return {
    hours: date.getHours(),
    minutes: date.getMinutes(),
    seconds: date.getSeconds(),
  };
}
