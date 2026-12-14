# MON-RED Design System (Linear Operate)

Source of truth for staff UI density, chrome, and primitives. Prefer these tokens over one-off Tailwind sizes.

**Authority:** This file wins over Impeccable, Taste Skill, or any other design skill output. Skills are audit-only — they must not invent a second palette, typography, or breakpoint contract.

## Mode

**Operate** — network/ops dashboard. Scanability and restraint over marketing flourish.

## Breakpoint contract

| Token | Width | Chrome |
| --- | --- | --- |
| phone | `< 768px` (`md`) | Top bar + bottom tabs + Más sheet. No sidebar. |
| desktop | `≥ 768px` | Sidebar (or tablet rail). No bottom tabs. |

Overlays: sheet below `md`, dialog / side drawer at `md+`. Do not use `sm` (640) for shell/overlay pivots.

**QA viewports:** 360 × 800, 390 × 844, 768 × 1024, 1280 × 800 — light and dark. Do not adopt Taste’s 1440-first pass as the primary contract.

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

Tracking: `-0.015em` on UI. Mono for IPs, latencies, IDs. Placeholders ≥ 12px (never 11px).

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

**Rule:** body copy on tinted callouts is always `--text-primary`. Never put `text-amber-500` / `text-rose-400` / `text-sky-500` on `bg-*-500/10–15` for readable text. Use `.status-chip status-chip-*` or `--status-*-fg` for chip labels. Status dots and Button `danger` must use status tokens — not raw Tailwind emerald/rose/indigo.

## Anti-slop

Forbidden defaults (Impeccable / Emil “AI tells”):

- Purple / indigo marketing gradients, Inter or Roboto as UI face, “AI beige” cream+serif stacks
- Italic serif for UI hierarchy, side-tab accent borders, pulsing dots without semantic meaning
- Cards nested in cards, generic CTAs (“Get started”, “Submit”), raw hex outside tokens
- Glassmorphism beyond intentional chrome (`--chrome-blur` on phone top/tab bar only)

Keep Linear Operate: warm paper `#f7f7f5`, near-black accent, IBM Plex, hairline borders.

## Motion

- UI animations under **300ms**. Enter: ease-out; exit ~20% faster. Prefer `transform` / `opacity`.
- Overlays enter from a visible scale floor (`~0.98`), not `scale(0)`.
- Press feedback: global `button:active` uses `scale(0.97)` on coarse pointers only — do **not** stack a second Tailwind `active:scale-*` on the same control. `.btn-primary:active` may use `0.985` (slightly firmer primary).
- Honor `@media (prefers-reduced-motion: reduce)` — disable non-essential transforms and decorative pulses.

## Forms

- Visible label on every field (never placeholder-only).
- Phone inputs ≥ **16px** and ≥ **44px** min height; desktop may densify at `md+`.
- One primary action per view; destructive actions spatially separated.
- **Select controls:**
  - Native `<select>` via `Field` — form fields and filters inside sheets.
  - `SelectMenu` — phone-only view/section switchers (no search); shows selected label on the trigger.
  - Combobox / `cmdk` — only when the list needs search (e.g. CommandPalette).

## Callout

Use `Callout` (`components/ui/Callout.tsx`) + `.callout-*`:

- Tone colors apply to **icon / background / border only**.
- Body text = `--text-primary` (readable in light and dark).

## Primitives

Use shared components instead of copy-pasting `min-h-11 md:h-8`:

- `Button` / `IconButton` — `size="md"` (default, touch) or `size="sm"` (chrome dense)
- `Field` / native `Select` / `SelectMenu` / `Callout`
- `PageHeader` — `actions` slot is `w-auto` (title + actions can share one band)
- `Modal` / `SlideDrawer` / `FilterSheet` — Escape, focus trap, restore focus, scroll lock
- `Toast` (single stack) / `Skeleton` / `Tooltip` / `Checkbox` / `Switch`
- `SegmentedTabs` / `DropdownMenu` (supports `href` items) / `DataCard` / `ScrollRegion`
- Status / criticality badges via `Primitives` (`.status-chip-*`)

**Page actions:** bordered `Button variant="secondary"`. **Sidebar Audio / Alertas:** same `Button` (not unmarked `bg-subtle` pills).

**Debt:** migrate remaining raw `btn-primary` / `btn-secondary` / `input-field` in features to `Button` / `Field` (~212 buttons, ~213 inputs, ~70 selects).

**Dependencies:** `cmdk` is allowed and restyled; its transitive Radix is accepted. Do not add Sonner/Vaul — toast/drawer are internal.

## Surfaces

| Surface | Policy |
| --- | --- |
| Staff app + Auth | Full Linear Operate kit + tokens |
| Portal (staff-facing helpdesk chrome) | Kit; no extra `portal-shell` gradient |
| Public report (`?mode=report`) | Named secondary surface — still ≥44px targets, ≥16px inputs, `--status-*` (no private hex for status) |
| Widget / Control (`?mode=widget\|control`) | Same kit tokens; inventory in migrations |

## Chrome rules

1. One theme toggle in the active chrome for the breakpoint.
2. No floating “island” nav.
3. Tab clearance is in-flow bottom nav — do not pad pages with island clearances.
4. Never set unlayered `display` on phone-only chrome that fights `md:hidden`.
5. Morphicons only on state toggles (theme, audio, notifications, sheet close) — not static nav icons.
