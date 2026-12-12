# MON-RED Design System (Linear Operate)

Source of truth for staff UI density, chrome, and primitives. Prefer these tokens over one-off Tailwind sizes.

## Mode

**Operate** — network/ops dashboard. Scanability and restraint over marketing flourish.

## Breakpoint contract

| Token | Width | Chrome |
| --- | --- | --- |
| phone | `< 768px` (`md`) | Top bar + bottom tabs + Más sheet. No sidebar. |
| desktop | `≥ 768px` | Sidebar (or tablet rail). No bottom tabs. |

Overlays: sheet below `md`, dialog / side drawer at `md+`. Do not use `sm` (640) for shell/overlay pivots.

## Type

IBM Plex Sans + IBM Plex Mono (data).

**Root rem:** `html` stays at `16px` so Tailwind rem utilities (`min-h-11` = 44px) remain correct. Body uses `--text-body` for reading size — never set a non-16px `font-size` on `html`.



| Role | Size | Weight |
| --- | --- | --- |
| Caption | 12px (`--text-caption`) | 500 |
| Label | 13px (`--text-label`) | 500 |
| Body | 14px (`--text-body`) | 400 |
| Title | 18px (`--text-title`) | 600 |
| Display / page | 20px (`--text-display`) | 600 |

Tracking: `-0.015em` on UI. Mono for IPs, latencies, IDs.

## Space

`--space-1`…`--space-6` → 4 / 8 / 12 / 16 / 24 / 32 px. Tight within groups; generous between sections.

## Radius & elevation

- Control: 8px · Panel: 12px · Sheet: 16px
- Prefer hairline border **or** one soft shadow — not both

## Color

Semantic CSS variables only (`--bg-*`, `--text-*`, `--border-*`, `--accent-*`). Status greens/ambers/roses for state, not decoration.

## Primitives

Use shared components instead of copy-pasting `min-h-11 md:h-8`:

- `Button` / `IconButton`
- `PageHeader`
- `Modal` / `SlideDrawer`
- `SegmentedTabs` / `DataCard`

## Chrome rules

1. One theme toggle in the active chrome for the breakpoint.
2. No floating “island” nav.
3. Tab clearance is in-flow bottom nav — do not pad pages with island clearances.
4. Never set unlayered `display` on phone-only chrome that fights `md:hidden`.
