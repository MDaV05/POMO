import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { Bell, CloudRain, Disc3, Volume2, VolumeX, Waves } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import type { AmbientChannel } from '@/lib/ambientAudio';

interface ChannelMeta {
  key: AmbientChannel;
  labelKey: 'rain' | 'brownNoise' | 'vinylCrackle';
  Icon: typeof CloudRain;
}

interface PopoverCoords {
  top: number;
  insetInlineStart: number;
  width: number;
  maxHeight: number;
  transformOrigin: string;
}

const CHANNELS: readonly ChannelMeta[] = [
  { key: 'rain', labelKey: 'rain', Icon: CloudRain },
  { key: 'brownNoise', labelKey: 'brownNoise', Icon: Waves },
  { key: 'vinylCrackle', labelKey: 'vinylCrackle', Icon: Disc3 },
];

const VIEWPORT_MARGIN = 12;
const POPOVER_GAP = 10;
const POPOVER_MAX_WIDTH = 304;
const POPOVER_FALLBACK_HEIGHT = 288;
const EXIT_DURATION_MS = 110;
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function AmbientAudioBar() {
  const {
    t,
    ambientEngine,
    ambientState,
    setAmbientChannel,
    setAmbientMasterVolume,
    toggleAmbientMuted,
  } = useSettings();

  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [entered, setEntered] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const exitTimerRef = useRef<number | null>(null);

  const clearExitTimer = useCallback(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearExitTimer();
  }, [clearExitTimer]);

  useEffect(() => {
    if (open) {
      clearExitTimer();
      setRendered(true);
      return;
    }

    setEntered(false);
    if (rendered) {
      clearExitTimer();
      exitTimerRef.current = window.setTimeout(() => {
        setRendered(false);
        setCoords(null);
        exitTimerRef.current = null;
      }, EXIT_DURATION_MS);
    }
  }, [open, rendered, clearExitTimer]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isRtl = document.documentElement.dir === 'rtl';
    const width = Math.min(vw - VIEWPORT_MARGIN * 2, POPOVER_MAX_WIDTH);
    const popoverHeight =
      popoverRef.current?.offsetHeight ?? POPOVER_FALLBACK_HEIGHT;

    // On wide desktop viewports, open beside the dock (never covering the centered 25:00 ring)
    const spaceBeside = isRtl ? vw - rect.right - VIEWPORT_MARGIN : rect.left - VIEWPORT_MARGIN;
    const openBeside = vw >= 980 && spaceBeside >= width + 24;

    if (openBeside) {
      const dockPad = 56;
      const targetLeft = isRtl ? rect.right + dockPad : rect.left - width - dockPad;
      const clampedBesideLeft = Math.max(
        VIEWPORT_MARGIN,
        Math.min(targetLeft, vw - width - VIEWPORT_MARGIN)
      );
      const insetInlineStart = isRtl
        ? Math.max(VIEWPORT_MARGIN, vw - (clampedBesideLeft + width))
        : clampedBesideLeft;
      const top = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rect.bottom - popoverHeight, vh - popoverHeight - VIEWPORT_MARGIN)
      );
      setCoords({
        top,
        insetInlineStart,
        width,
        maxHeight: Math.max(180, vh - VIEWPORT_MARGIN * 2),
        transformOrigin: isRtl ? 'left bottom' : 'right bottom',
      });
      return;
    }

    const centerLeft = rect.left + rect.width / 2 - width / 2;
    const clampedLeft = Math.max(
      VIEWPORT_MARGIN,
      Math.min(centerLeft, vw - width - VIEWPORT_MARGIN)
    );
    const insetInlineStart = isRtl
      ? Math.max(VIEWPORT_MARGIN, vw - (clampedLeft + width))
      : clampedLeft;

    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN;
    // Prefer opening above the dock trigger so the popover sits cleanly away from controls
    const openAbove =
      spaceAbove >= popoverHeight + POPOVER_GAP || spaceAbove >= spaceBelow;
    const top = openAbove
      ? Math.max(VIEWPORT_MARGIN, rect.top - POPOVER_GAP - popoverHeight)
      : Math.min(
          rect.bottom + POPOVER_GAP,
          Math.max(VIEWPORT_MARGIN, vh - popoverHeight - VIEWPORT_MARGIN)
        );

    const originX = Math.max(
      0,
      Math.min(width, rect.left + rect.width / 2 - clampedLeft)
    );
    const originY = openAbove ? 'bottom' : 'top';

    setCoords({
      top,
      insetInlineStart,
      width,
      maxHeight: Math.max(180, vh - VIEWPORT_MARGIN * 2),
      transformOrigin: `${Math.round(originX)}px ${originY}`,
    });
  }, []);

  useLayoutEffect(() => {
    if (!rendered || !open) return;

    updatePosition();
    const rafId = window.requestAnimationFrame(() => {
      updatePosition();
      setEntered(true);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [rendered, open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    function isInside(target: EventTarget | null): boolean {
      if (!(target instanceof Node)) return false;
      return Boolean(
        rootRef.current?.contains(target) || popoverRef.current?.contains(target)
      );
    }

    function closeAndFocusTrigger() {
      setOpen(false);
      triggerRef.current?.focus();
    }

    function handlePointerDown(event: PointerEvent) {
      if (!isInside(event.target)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (document.querySelector('dialog[open]')) return;
        event.preventDefault();
        closeAndFocusTrigger();
        return;
      }

      if (event.key === 'Tab' && popoverRef.current) {
        const focusables = Array.from(
          popoverRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        );
        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (!event.shiftKey && active === triggerRef.current) {
          event.preventDefault();
          first.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          closeAndFocusTrigger();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          closeAndFocusTrigger();
        }
      }
    }

    function handleFocusOut(event: FocusEvent) {
      if (event.relatedTarget && !isInside(event.relatedTarget)) {
        setOpen(false);
      }
    }

    const rootEl = rootRef.current;
    const popoverEl = popoverRef.current;
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    rootEl?.addEventListener('focusout', handleFocusOut);
    popoverEl?.addEventListener('focusout', handleFocusOut);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      rootEl?.removeEventListener('focusout', handleFocusOut);
      popoverEl?.removeEventListener('focusout', handleFocusOut);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  const masterPercent = Math.round(ambientState.masterVolume * 100);
  const hasActiveChannel =
    !ambientState.muted &&
    (ambientState.rain > 0 ||
      ambientState.brownNoise > 0 ||
      ambientState.vinylCrackle > 0);

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          open || hasActiveChannel
            ? 'border-accent/40 bg-accent-soft text-accent'
            : 'border-transparent text-desk-ink/85 hover:bg-desk-elevated/80 hover:text-desk-ink'
        }`}
      >
        {ambientState.muted ? (
          <VolumeX className="size-4 shrink-0" aria-hidden="true" />
        ) : (
          <Volume2 className="size-4 shrink-0" aria-hidden="true" />
        )}
        <span>{t.audio.title}</span>
        {ambientState.muted && (
          <span className="text-xs opacity-75">({t.audio.off})</span>
        )}
      </button>

      {rendered &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={t.audio.title}
            style={{
              position: 'fixed',
              top: coords ? `${coords.top}px` : '0px',
              insetInlineStart: coords ? `${coords.insetInlineStart}px` : '0px',
              width: coords
                ? `${coords.width}px`
                : `min(calc(100vw - 24px), ${POPOVER_MAX_WIDTH}px)`,
              maxHeight: coords ? `${coords.maxHeight}px` : 'calc(100dvh - 24px)',
              transformOrigin: coords?.transformOrigin ?? 'bottom center',
              transform: entered && coords ? 'translateY(0) scale(1)' : 'translateY(4px) scale(0.96)',
              opacity: entered && coords ? 1 : 0,
              pointerEvents: open ? 'auto' : 'none',
              transition: open
                ? 'opacity 160ms cubic-bezier(0.23, 1, 0.32, 1), transform 160ms cubic-bezier(0.23, 1, 0.32, 1)'
                : `opacity ${EXIT_DURATION_MS}ms cubic-bezier(0.23, 1, 0.32, 1), transform ${EXIT_DURATION_MS}ms cubic-bezier(0.23, 1, 0.32, 1)`,
            }}
            className="glass-panel z-50 overflow-y-auto rounded-2xl border border-desk-line-strong p-4"
          >
            {/* Master controls */}
            <div className="flex items-center justify-between gap-2 border-b border-desk-line pb-3">
              <button
                type="button"
                onClick={toggleAmbientMuted}
                aria-pressed={ambientState.muted}
                aria-label={t.audio.masterMute}
                className={`pressable inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                  ambientState.muted
                    ? 'border-accent/50 bg-accent-soft text-accent'
                    : 'border-desk-line-strong bg-desk-bg/50 text-desk-ink hover:border-accent/40'
                }`}
              >
                {ambientState.muted ? (
                  <VolumeX className="size-3.5" aria-hidden="true" />
                ) : (
                  <Volume2 className="size-3.5" aria-hidden="true" />
                )}
                <span>{t.audio.masterMute}</span>
              </button>

              <button
                type="button"
                onClick={() => ambientEngine.playPulseChime()}
                disabled={ambientState.muted}
                className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-desk-line-strong bg-desk-bg/50 px-3 text-xs font-medium text-desk-ink transition-colors hover:border-accent/40 disabled:opacity-40"
              >
                <Bell className="size-3.5" aria-hidden="true" />
                <span>{t.audio.testChime}</span>
              </button>
            </div>

            {/* Master volume slider */}
            <label className="mt-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-desk-ink">{t.audio.title}</span>
                <span dir="ltr" className="font-telemetry text-xs text-desk-muted">
                  {ambientState.muted ? t.audio.off : `${masterPercent}%`}
                </span>
              </div>
              <input
                type="range"
                dir="ltr"
                min={0}
                max={100}
                step={1}
                value={masterPercent}
                style={{ '--slider-pct': `${masterPercent}%` } as CSSProperties}
                aria-label={`${t.audio.title} ${masterPercent}%`}
                onChange={(e) => {
                  setAmbientMasterVolume(Number(e.target.value) / 100);
                }}
              />
            </label>

            {/* Ambient channels */}
            <div className="mt-4 space-y-3 border-t border-desk-line pt-3.5">
              {CHANNELS.map(({ key, labelKey, Icon }) => {
                const pct = Math.round(ambientState[key] * 100);
                const active = pct > 0 && !ambientState.muted;
                return (
                  <label key={key} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1.5 ${
                          active ? 'text-desk-ink' : 'text-desk-muted'
                        }`}
                      >
                        <Icon
                          className={`size-3.5 shrink-0 ${active ? 'text-accent' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{t.audio[labelKey]}</span>
                      </span>
                      <span
                        dir="ltr"
                        className={`font-telemetry text-xs ${
                          active ? 'text-accent' : 'text-desk-muted'
                        }`}
                      >
                        {String(pct).padStart(2, '0')}%
                      </span>
                    </div>
                    <input
                      type="range"
                      dir="ltr"
                      min={0}
                      max={100}
                      step={1}
                      value={pct}
                      style={{ '--slider-pct': `${pct}%` } as CSSProperties}
                      aria-label={t.audio[labelKey]}
                      onChange={(e) => {
                        setAmbientChannel(key, Number(e.target.value) / 100);
                      }}
                    />
                  </label>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
