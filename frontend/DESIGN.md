# MON-RED Design System (Linear Operate)

Source of truth for staff UI density, chrome, and primitives. Prefer these tokens over one-off Tailwind sizes.

**Authority:** This file wins over Impeccable, Taste Skill, or any other design skill output. Skills are audit-only — they must not invent a second palette, typography, or breakpoint contract.

**Apple chrome only (`ui/apple-theme-trial`):** colors / sidebar / phone dock via `apple-theme.css`. Staff content uses `.operate-workbench` (Linear density). Do not inflate NOC/lists with App Store padding or `rounded-2xl`.

| Surface | Source |
| --- | --- |
| Desktop (≥768) | [Designing for macOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos), [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars) |
| Phone (<768) | [Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars), [iOS/iPadOS 27 Figma](https://www.figma.com/community/file/1651309003795292092), [App Icon template](https://www.figma.com/community/file/1645923469870515372) |
| Tokens / SF / kits | [Apple Design Resources](https://developer.apple.com/design/resources/) |

## Mode

**Operate** — network/ops dashboard. Scanability and restraint over marketing flourish.

## Breakpoint contract

| Token | Width | Chrome |
| --- | --- | --- |
| phone | `< 768px` (`md`) | Top bar (marca + **sección** + tema) + floating dock (tabs + **Más** → drawer). No duplicate `⋯` in header. **Phone-only** — never on desktop. |
| desktop | `≥ 768px` | Sidebar expanded (~232px) or icon rail (~56px, `localStorage` `mon-red-sidebar`). No bottom dock / phone topbar. |

**Phone title contract:** the top bar already shows the section name. Wrap `PageHeader` in `hidden md:block` (or omit it on phone). Never stack a second page `h1` under the top bar — that reads as ~+150% chrome.

Overlays: sheet below `md`, dialog / side drawer at `md+`. Do not use `sm` (640) for shell/overlay pivots.

**QA viewports:** 360 × 800, 390 × 844, 768 × 1024, 1280 × 800 — light and dark. Do not adopt Taste’s 1440-first pass as the primary contract.

## Type

**San Francisco** (Apple) — [developer.apple.com/fonts](https://developer.apple.com/fonts/):

- UI: **SF Pro** via system stack (`-apple-system`, `BlinkMacSystemFont`, `SF Pro Text` / `SF Pro Display`)
- Data / code: **SF Mono** (`SF Mono`, `ui-monospace`, Menlo, Consolas)
- Do **not** load IBM Plex, Inter, Roboto, or Google Fonts. Do not self-host SF binaries (Apple license); rely on the OS.

**Root rem:** `html` stays at `16px` so Tailwind rem utilities (`min-h-11` = 44px) remain correct. Body uses `--type-body` for reading size — never set a non-16px `font-size` on `html`.

| Role | Size | Weight |
| --- | --- | --- |
| Caption | 11px (`--type-caption`) | 500 |
| Label | 12px (`--type-label`) | 500 |
| Body | 13px (`--type-body`) | 400 |
| Title | 16px (`--type-title`) | 600 |
| Display / page | 18px (`--type-display`) | 600 |

**Critical:** never use `text-[var(--type-title)]` for size — Tailwind treats it as **color**. Use theme classes or `text-[length:var(--type-title)]` / `@utility type-title`.

**@theme remap (root):** Tailwind `text-xs`→11, `text-sm`→12, `text-base`→13, `text-lg`→16, `text-xl`→18. Do not reintroduce default Tailwind type (sm=14 / base=16) — that reads as ~+120% zoom.

Tracking: `-0.015em` on UI. Mono for IPs, latencies, IDs. Placeholders ≥ **12px** (hardcoded on `.input-field::placeholder`; caption token may be 11 for meta).

**Muted vs secondary:** `--text-muted` (`#5c5c56` light) is for placeholders / “Apagada”. Data labels and meta use `--text-secondary`.

## Space

`--space-1`…`--space-6` → 4 / 8 / 12 / 16 / 24 / 32 px. Tight within groups; generous between sections.

## Density (lists & operate surfaces)

Content must outrank chrome. Filters, buttons, and labels never dominate the data.

### Operate content (work surfaces)

Shell chrome (phone topbar / dock / sidebar) stays Linear-dense. **Content** must read as a NOC workbench — not a flat Minimal list.

| Surface | Pattern |
| --- | --- |
| Phone (`< md`) | `OperateRow` / `DataCard` — compact (`px-3 py-2`). Hierarchy: **title → status chips → meta → actions**. Verbos visibles (`Button size="sm"` / `md` touch); `IconButton` only for secondary ⋯. |
| Desktop (`≥ md`) | Rows with **body**: hairline panel or `DataTableSurface` + rich rows (chips + meta + CTAs). Prefer `OperateRow` over bare one-line `DataRow` for actionable entities. Full width of main (avoid `max-w-3xl` on operate lists). |
| KPIs / signals | `SignalStrip` — **2–4** items (`Sparkline` or `KpiStat`). Hard cap 4; extra metrics → chips in A or panel header. |
| Panels | `PanelShell` — title + count + scroll body. Overview / dashboards: primary list + side feed on `lg+` via `WorkbenchGrid`. |
| Toolbar | One band; search `max-w-sm`–`max-w-lg`; page actions via `Button size="md"` → **44× phone / 28× desktop** (`h-11` / `md:h-7`). Never zero `min-h` on header buttons. |
| Empty | `EmptyWorkbench` — icon 40×40 in circle, body title, caption detail, dual CTA when operate. Left-aligned `max-w-md`; no centered marketing hero. |
| Forbidden | `text-[15px]+` on list items, `rounded-2xl` / `rounded-xl` new in operate, panel radius ≥18px, marketing-inflated type scale, `p-8` / `p-12` on list shells, nested cards-in-cards, marketing hero padding, **6 equal `KpiStat`**, **tinted `rounded-full` pills in PageSituation**, empty one-liner without CTA. Status: `--status-*` / `.status-chip-*` only (no raw emerald/rose on readable text). |

Primitives: `OperateRow`, `KpiStat`, `PanelShell`, `DataCard`, `DataList`, `DataRow`, `DataTableSurface` in `ResponsiveData.tsx`. Page kit: `PageRoot`, `PageSituation`, `SignalStrip`, `WorkbenchGrid`, `EmptyWorkbench`.

## Page bands A / B / C

Staff feature pages share one composition (canonical: Overview).

```
PageRoot → PageHeader (md+ only) → A PageSituation → B SignalStrip (optional) → C WorkbenchGrid
```

| Band | Component | Role |
| --- | --- | --- |
| A | `PageSituation` | &lt;2s answer: healthy? / which queue hurts? `variant="hero"` (ring) or `"strip"`. ≤3 chips. |
| B | `SignalStrip` | Evidence: 2–4 sparklines/KPIs. Omit when no series and counts already in A. |
| C | `WorkbenchGrid` | Work: `full` \| `main-rail` \| `split-equal`. `fill` on md+ so canvas uses height (`flex-1 min-h-0`). |

**Gaps:** only `gap-3` (12px) phone / `gap-3.5` (14px) desktop between bands. Situation pad `p-2.5 md:p-3`; signal cards `p-2.5`. Radius: `--radius-panel` 12px / `--radius-control` 8px (Apple trial keeps SF colors/tracking — **not** inflated 15px body or 18px panels). Typography: Operate dense (`--type-body` 13px; never ≥15px on list/operate). Band A metrics: **inline stats** (label muted + value mono; status color on number only) — **forbidden** tinted `rounded-full` pills in A. TV NOC may use explicit large type as documented exception. Motion: hero/signal enter + ring only — **no** stagger on list rows. Phone: hide `PageHeader`; actions row `md:hidden` only when actions exist.

## Radius & elevation

- Control: 8px · Panel: 12px · Sheet: 16px
- Prefer hairline border **or** one soft shadow — not both
- Feature pages: do **not** use `rounded-2xl` — stick to tokens above

## Color & status

Semantic CSS variables only (`--bg-*`, `--text-*`, `--border-*`, `--accent-*`).

| Mode | Feel |
| --- | --- |
| Light | **Modern zinc** — neutral canvas `#f4f4f5` / white surfaces (no lavender `#f2f2f7`, no warm cream); zinc text; green / amber / red / sky status. |
| Dark | **NOC chroma** — near-black canvas, surfaces `#111`, saturated emerald / orange / rose status (legacy MON-RED dark). |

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

Keep Operate + SF (system): light Apple grouped gray / white; dark NOC chroma. No warm cream paper, no pastel status mud.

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
  - `SelectMenu` — **all** selects (filters, forms, sheets, modals). Closed + open chrome must match Operate tokens; no native OS `<select>` in staff UI.
  - `DateMenu` — hybrid date filter: type `dd/mm/aaaa` or open calendar panel (ISO value externally; not native `type="date"` in toolbars).
  - Combobox / `cmdk` — only when the list needs search (e.g. CommandPalette).
  - Legacy `Field` `Select` remains exported only for emergency; do not use in new or touched UI.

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
- `OperateRow` / `KpiStat` / `PanelShell` — operate workbench content
- Status / criticality badges via `Primitives` (`.status-chip-*`)

**Page actions:** bordered `Button variant="secondary"`. **Sidebar Audio / Alertas:** same `Button` (not unmarked `bg-subtle` pills).

**Debt:** migrate remaining raw `btn-primary` / `btn-secondary` / `input-field` in features to `Button` / `Field` (~212 buttons, ~213 inputs, ~70 selects).

**Dependencies:** `cmdk` is allowed and restyled; its transitive Radix is accepted. Do not add Sonner/Vaul — toast/drawer are internal.

## Surfaces

| Surface | Policy |
| --- | --- |
| Staff app + Auth | Full Linear Operate kit + tokens |
| Portal (staff-facing helpdesk chrome) | Kit; no extra `portal-shell` gradient |
| Public report (`/report`) | Named secondary surface — still ≥44px targets, ≥16px inputs, `--status-*` (no private hex for status) |
| Widget / Control (`/widget`, `/control`) | Same kit tokens; inventory in migrations |

## Chrome rules

1. One theme toggle in the active chrome for the breakpoint.
2. No floating “island” nav.
3. Tab clearance is in-flow bottom nav — do not pad pages with island clearances.
4. Never set unlayered `display` on phone-only chrome that fights `md:hidden`.
5. Morphicons only on state toggles (theme, audio, notifications, sheet close) — not static nav icons.
