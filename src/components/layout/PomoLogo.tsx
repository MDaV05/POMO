import type { SceneId } from '@/contexts/SettingsContext';

export interface PomoLogoProps {
  /** Pixel width and height (square 1:1 mark). */
  size?: number;
  /** Optional explicit scene override; defaults to the active CSS `[data-scene]`. */
  scene?: SceneId;
  className?: string;
}

/**
 * Geometric vector recreation of POMO's moon-in-arc focus mark.
 * Automatically adapts to `dusk`, `starlit`, and `noir` via CSS so it renders
 * safely even outside `<SettingsProvider>`.
 */
export function PomoLogo({ size = 28, scene: sceneProp, className = '' }: PomoLogoProps) {
  const overrideStyle = sceneProp
    ? {
        stroke: sceneProp === 'dusk' ? 'var(--accent)' : 'none',
        strokeWidth: sceneProp === 'dusk' ? 1.8 : 0,
      }
    : undefined;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* 270° clockwise open focus ring from 12 o'clock to 9 o'clock */}
      <path
        d="M 50 15 A 35 35 0 1 1 15 50"
        stroke="var(--accent)"
        strokeWidth="7.5"
        strokeLinecap="round"
      />
      {/* Centered sleek crescent moon (outer r=16.5 minus cutout r=14) */}
      <path
        d="M 45.29 34.92 A 16.5 16.5 0 1 0 65.08 54.71 A 14 14 0 0 1 45.29 34.92 Z"
        fill="var(--ink-primary)"
        strokeLinejoin="round"
        className="pomo-logo-moon"
        style={overrideStyle}
      />
    </svg>
  );
}
