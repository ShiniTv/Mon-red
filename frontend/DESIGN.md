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

**Muted vs secondary:** `--text-muted` (`#5c5c56` light) is for placeholders / “Apagada”. Data labels and meta use `--text-secondary`.

## Space

`--space-1`…`--space-6` → 4 / 8 / 12 / 16 / 24 / 32 px. Tight within groups; generous between sections.

## Radius & elevation

- Control: 8px · Panel: 12px · Sheet: 16px
- Prefer hairline border **or** one soft shadow — not both

## Color & status

Semantic CSS variables only (`--bg-*`, `--text-*`, `--border-*`, `--accent-*`).

Status tokens (light + `.dark`):

| Token | Role |
| --- | --- |
| `--status-ok-*` | Online / success chips |
| `--status-warn-*` | Degraded / high / warning |
| `--status-danger-*` | Offline / failed / critical |
| `--status-info-*` | Info / maintenance |

**Rule:** body copy on tinted callouts is always `--text-primary`. Never put `text-amber-500` / `text-rose-400` / `text-sky-500` on `bg-*-500/10–15` for readable text. Use `.status-chip status-chip-*` or `--status-*-fg` for chip labels.

## Callout

Use `Callout` (`components/ui/Callout.tsx`) + `.callout-*`:

- Tone colors apply to **icon / background / border only**.
- Body text = `--text-primary` (readable in light and dark).

## Primitives

Use shared components instead of copy-pasting `min-h-11 md:h-8`:

- `Button` / `IconButton` — `size="md"` (default, touch) or `size="sm"` (chrome dense)
- `Callout`
- `PageHeader` — `actions` should be `Button`s
- `Modal` / `SlideDrawer`
- `SegmentedTabs` / `DataCard`
- Status / criticality badges via `Primitives` (`.status-chip-*`)

**Page actions:** bordered `Button variant="secondary"`. **Sidebar Audio / Alertas:** same `Button` (not unmarked `bg-subtle` pills).

**Oleada 2 (deuda):** migrar raw `btn-primary` / `btn-secondary` restantes en Settings / Incidents / Scanner (~200 usos) a `Button`.

## Chrome rules

1. One theme toggle in the active chrome for the breakpoint.
2. No floating “island” nav.
3. Tab clearance is in-flow bottom nav — do not pad pages with island clearances.
4. Never set unlayered `display` on phone-only chrome that fights `md:hidden`.
5. Morphicons only on state toggles (theme, audio, notifications, sheet close) — not static nav icons.
