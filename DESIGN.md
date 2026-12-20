# POMO — Design System (Centered Atmospheric Focus Studio)

POMO uses a **3-scene Centered Atmospheric Focus Studio** with warm translucent surfaces, a dead-center circular SVG timer ring, and a calm floating control dock.

> **Retired:** The previous strict `0px` monochrome brutalism (`Xerox Noir` shell, condensed `Anton` numerals, checkerboard dividers, corner crosshairs, tilted stamps, and instant `.ink-flip` inversion) is retired.

## Night Scenes (`data-scene` on `<html>`, persisted in `pomo_scene_v1`)

| Token | `dusk` (`غروب گرم`, default) | `starlit` (`شب پرستاره`) | `noir` (`کلاسیک سیاه`) |
| --- | --- | --- | --- |
| `--bg-canvas` | `#120e10` | `#0b0e18` | `#0a0a0c` |
| `--bg-cell` | `rgba(29, 23, 25, 0.78)` | `rgba(18, 23, 39, 0.78)` | `rgba(18, 18, 22, 0.84)` |
| `--bg-elevated` | `rgba(38, 30, 32, 0.88)` | `rgba(25, 32, 54, 0.88)` | `rgba(26, 26, 30, 0.92)` |
| `--ink-primary` | `#f3ece1` | `#eef1f8` | `#edeae0` |
| `--ink-muted` | `#a89d92` | `#96a0b8` | `#94918b` |
| `--line` | `rgba(243, 236, 225, 0.11)` | `rgba(238, 241, 248, 0.10)` | `rgba(237, 234, 224, 0.12)` |
| `--line-strong` | `rgba(243, 236, 225, 0.22)` | `rgba(238, 241, 248, 0.21)` | `rgba(237, 234, 224, 0.24)` |
| `--accent` | `#e5b567` | `#a79cf7` | `#edeae0` |
| `--accent-soft` | `rgba(229, 181, 103, 0.16)` | `rgba(167, 156, 247, 0.16)` | `rgba(237, 234, 224, 0.12)` |
| `--accent-ink` | `#191208` | `#110e24` | `#0a0a0c` |
| `--scene-stars-opacity` | `0.28` | `0.55` | `0.08` |

## Shared Geometry, Glass Chrome & Backdrop
- **Radii:** `--radius-sm: 8px`, `--radius-md: 14px`, `--radius-lg: 20px`, `--radius-pill: 9999px` (full Tailwind `rounded-*` scale enabled).
- **Elevation:** `--shadow-soft: 0 18px 50px rgba(0, 0, 0, 0.38)` and `--shadow-dock: 0 16px 48px rgba(0, 0, 0, 0.48)`.
- **Backdrop (`.scene-backdrop`):** Fixed `inset: 0`, `pointer-events: none` CSS radial-gradient atmosphere + subtle starfield layer (no image assets or canvas loops); dims softly under `[data-lights-out="true"]`. Subtle static film grain (`.overlay-grain`) at `0.025` opacity.
- **Glass panel (`.glass-panel`):** `background-color: var(--bg-cell)`, `backdrop-filter: blur(16px)`, `1px solid var(--line)`, `--shadow-soft`. Used for the header shell, floating dock, drawers, popovers, and auth card.
- **Lights Out (`[data-lights-out="true"]`):** Dims peripheral rails/controls while keeping the timer ring, modals, and active toast alerts at full legibility.

## Core Surfaces
- **Header & Mobile Nav:** Slim `52px` translucent top bar pinned at `top: 0` with `پومو`, pill active nav links, compact scene switcher, mute bell, and Lights Out toggle; mobile bottom bar with `>= 48px` targets and `بیشتر` overflow sheet.
- **Circular Timer Ring:** Dead-center responsive SVG ring (`var(--line-strong)` track, rounded `var(--accent)` clockwise progress arc from 12 o'clock) wrapping balanced tabular `dir="ltr"` numerals (`.font-display-timer` using `"Vazirmatn", "IBM Plex Mono", sans-serif`, `line-height: 1`, muted colon separator).
- **Floating Control Dock:** Unified rounded `.glass-panel` bar directly beneath the ring pairing `صدا` (popover anchored upward above the dock), primary `bg-accent text-accent-ink` CTA, and `پنل` drawer toggle.
- **Floating Roast Toast:** Fixed card below the header (`role="alert"`) with smooth enter/exit transitions so alerts never shift layout or push the header down.
- **Slide-Over Drawer:** Closed by default (`pomo_desk_drawer_v1`), sliding in from the left edge (`end-0` in RTL) over a subtle dim backdrop with `Escape` close and segmented tabs (`درس‌ها` | `رده‌بندی` | `گزارش‌ها`).

## Motion & Interaction (`emil-design-eng`)
- **Easing:** `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` for UI transitions (fast, interruptible exit vs. enter on popovers and drawers).
- **Tactile press:** `.pressable` applies `transform: scale(0.97)` on `:active` with `140ms var(--ease-out)`.
- **Touch-safe hovers:** Hover styles (including `.ink-flip:hover` and Lights Out reveal) are wrapped in `@media (hover: hover) and (pointer: fine)` so taps never leave sticky hover states.
- **Sliders:** `input[type="range"]` uses `direction: ltr` with a rounded `4px` track filled left-to-right in `var(--accent)` via `--slider-pct` and a crisp `14px` circular thumb.
- **Reduced motion:** Full `prefers-reduced-motion: reduce` support disables non-essential transitions and animations.

## Typography, RTL & Copy Rules
- **Readability floor:** Keep UI labels, dates, badges, and countdowns `>= 12px` (`text-xs` minimum for readable content).
- **Logical CSS only:** `ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `border-s-*`, `border-e-*`, `text-start`, `text-end`.
- **Voice:** Plain everyday Persian (`<html lang="fa" dir="rtl">`) with no sci-fi, military, or casefile roleplay jargon. Opt-in exception: **`unhinged` («تند»)** hostility mode intentionally uses harsh/profane friend-group roast copy.
- **Bidi safety:** Use `dir="rtl"` on Persian sentences with interpolated Latin tokens, `dir="ltr"` strictly on course codes (`OS-1`, `OS-2`), timers, numeric inputs, and auth/invite fields, and wrap inline Latin tokens in `\u2066...\u2069` LRI isolates via `isolateBidiIfLatin`.
