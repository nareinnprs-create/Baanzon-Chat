# Baanzon Chat UI System

Canonical reference for tokens, typography, spacing, radius, elevation, motion,
theming, icons, component rules and accessibility. The living specimen is the
UI Kit view at `client/src/components/UiKit/UiKitView.tsx` (route `/ui-kit`
once wired in `client/src/routes/index.tsx`).

Files that own this layer:

| File | Role |
|---|---|
| `client/src/style.css` | CSS custom properties (tokens) for light, dark, high-contrast and embedded (`gizmo`) scopes; base/legacy CSS |
| `client/src/mobile.css` | Mobile/nav/scroll helpers |
| `client/tailwind.config.cjs` | Tailwind theme: semantic colors from `packages/client/src/theme/utils/createTailwindColors.js`, plus type/radius/shadow/motion utilities |
| `packages/client/tailwind.preset.cjs` | Published appearance preset (`theme-*` utilities driven by the theme registry) |
| `client/src/components/UiKit/` | Specimen catalogue (`UiKitView.tsx`), canonical icon re-export (`icons.ts`) |
| `scripts/ui-audit.mjs` | Drift audit (raw palette classes, inline hex, lucide mixing, Recoil/Jotai) |

---

## 1. Layering policy

Use the highest layer that can express the need:

1. **Tailwind semantic tokens** — `bg-surface-*`, `text-text-*`, `border-border-*`,
   `bg-status-*`, `shadow-card|popover|dialog`, `rounded-surface*`, `text-h1|h2|body…`,
   `duration-fast|med|slow`. These resolve to CSS variables, so light/dark/
   high-contrast follow automatically.
2. **Shared primitives** — `@librechat/client` (`Button`, `Input`, `Select`,
   `Dialog`, `DropdownMenu`, `Alert`, `Chip`, `Tag`, `EmptyState`, `Skeleton`,
   `Spinner`, `Textarea`, `Label`, …) and `client/src/components/ui/*` plus
   `UiKit`. Compose variants before adding classes.
3. **Feature-local layout** — flex/grid, spacing, sizing and positioning that is
   genuinely local to one surface.

Rules:

- No raw Tailwind palette utilities (`bg-gray-500`, `text-red-600`, `bg-white`,
  `text-black`, …). Use the semantic role instead.
- No inline hex colors or `rgb(…)` literals in components. If the system cannot
  express a reusable need, add a token to `style.css` + `createTailwindColors.js`
  (with light/dark/high-contrast values) instead of a local color.
- Custom CSS is allowed only for behavior the utilities cannot express (layered
  animations, scrollbar/gutter mechanics, embedded third-party overrides).
  Keep it in `style.css`/`mobile.css` under a comment that says why.
- Legacy class aliases still in use (`.btn-neutral`, `.custom-btn`,
  `.text-token-text-primary`, `.border-token-border-*`, `.bg-token-surface-secondary`,
  `.icon-sm|md|lg|xl|2xl`, `.font-display`, `.markdown*`, `.prose*`, `.shimmer`,
  `.skeleton`, `.popover-ui`, `.select-item`, `.rotate-adjust-and-back`,
  `.ghost-badge`, `.badge-icon`, `.ios-wiggle`) are kept for existing callers.
  New code must not add references to them.

### Legacy CSS cleanup done in this foundation pass

- Removed unused `.btn-primary`, `.btn-secondary`, `.btn-small` (raw rgba
  palette, zero references in `client/src` and `packages/client/src`).
- `.btn-neutral` restated on `surface-secondary` / `border-medium` /
  `text-primary` / `surface-hover` tokens; redundant `.dark` overrides dropped
  (the high-contrast override remains).
- `select` base rule now uses `surface-primary`, `border-heavy`, `text-primary`,
  `--radius-sm` instead of `#fff` / `#8e8ea0` / `0` radius.
- Global `:focus-visible` now uses `--focus-ring-width`, `--focus-ring-color`,
  `--focus-ring-offset` (the old `#000`/`#fff` pair is gone; high-contrast keeps
  its 3px rule).
- `mobile.css`: `.azure-bg-color` uses `var(--provider-azure)`; prose links use
  `rgb(var(--link))` (the `#0066cc`/`#52a0ff` pair and its `.dark` override are gone).
- Duplicate `--provider-*` declarations removed from `.dark` (identical to the
  `html` block they inherit from).

---

## 2. Color tokens

Semantic colors are `R G B` channel triplets in `style.css`, wrapped by
`createTailwindColors()` as `rgb(var(--token) / <alpha-value>)`, so opacity
modifiers work (`bg-surface-primary/80`).

| Group | Tailwind roles | Notes |
|---|---|---|
| Surfaces | `surface-primary`, `surface-secondary`, `surface-tertiary`, `surface-primary-alt`, `surface-secondary-alt`, `surface-tertiary-alt`, `surface-hover`, `surface-hover-alt`, `surface-active`, `surface-active-alt`, `surface-dialog`, `surface-overlay`, `surface-submit`, `surface-submit-hover`, `surface-destructive`, `surface-destructive-hover`, `surface-chat`, `surface-code`, `surface-qr`, `surface-inverted`, `surface-fixed` | Elevation by surface tone; dialogs use `surface-dialog` |
| Text | `text-primary`, `text-secondary`, `text-tertiary`, `text-muted`, `text-inverted`, `text-fixed`, `text-on-status`, `text-warning`, `text-destructive` | Body copy uses `text-primary`; hints/meta use `text-secondary`/`text-muted` |
| Borders | `border-light`, `border-medium`, `border-heavy`, `border-xheavy`, `border-destructive` | `light` = hairline, `medium` = control edge, `heavy` = strong separation |
| Brand / actions | `accent-primary`, `accent-primary-hover`, `surface-submit`, `surface-submit-hover`, `link`, `link-hover`, `link-visited`, `brand-purple`, `brand-celadon`, `ring-primary` | Submit buttons: `bg-surface-submit text-text-on-status` |
| Status | `status-success|info|warning|error|neutral`, each with `-subtle`, `-border`, `-strong` (neutral has `-subtle`, `-border`) | Pair with text, never color alone |
| Data viz | `series-1` … `series-7` | Fixed slot order is the CVD-safety mechanism |
| Syntax | `--syntax-*` (CSS only) | Code highlighting |
| Chart widget | `chart-widget-surface`, `chart-widget-stroke` | Embedded dashboard scope |

Brand palette raw ramps (`--gray-*`, `--red-*`, `--amber-*`, `--blue-*`,
`--green-*`, `--brand-graphite`, `--brand-celadon`, `--brand-soft-white`,
`--brand-steel`, `--bc-*`, `--aurora-*`) exist in `:root` for token definitions
and brand artwork; components must not consume them directly.

---

## 3. Typography

Rem-based so the browser text-size preference applies. Font stacks:
`sans` = Manrope, Inter, system-ui, sans-serif; `mono` = JetBrains Mono, monospace;
`.font-display` = Instrument Serif (marketing hero / greeting only).

| Utility | CSS variables | Size | Leading | Weight | Tracking |
|---|---|---|---|---|---|
| `text-display` | `--type-display-*` | 2.25rem (36px) | 1.15 | 600 | -0.02em |
| `text-h1` | `--type-h1-*` | 1.75rem (28px) | 1.25 | 600 | -0.015em |
| `text-h2` | `--type-h2-*` | 1.25rem (20px) | 1.35 | 600 | -0.01em |
| `text-h3` | `--type-h3-*` | 1.0625rem (17px) | 1.4 | 600 | -0.005em |
| `text-body` | `--type-body-*` | 0.9375rem (15px) | 1.55 | 400 | — |
| `text-body-sm` | `--type-body-sm-*` | 0.875rem (14px) | 1.5 | 400 | — |
| `text-caption` | `--type-caption-*` | 0.75rem (12px) | 1.4 | 500 | 0.01em |

Tailwind defaults (`text-xs`, `text-sm`, `text-base`, `text-lg`, `text-xl`,
…) and legacy CSS aliases (`--font-size-xs|sm|base|lg|xl`, `--markdown-font-size`)
remain unchanged for existing code.

Usage: one `h1` per view; section headings `h2`; card/sub-section headings `h3`.
Message markdown keeps `.prose` / `.message-content` sizing.

---

## 4. Spacing

4px grid. Named tiers are CSS variables and additive Tailwind spacing keys
(`p-md`, `gap-lg`, `size-sm`, …). Numeric Tailwind spacing (`p-4`, `gap-2`)
remains valid and maps to the same grid.

| Token | CSS variable | Value | Typical use |
|---|---|---|---|
| `2xs` | `--space-2xs` | 4px | Icon-to-label gap, tight stacks |
| `xs` | `--space-xs` | 8px | Inline controls, chip padding |
| `sm` | `--space-sm` | 12px | Compact control padding |
| `md` | `--space-md` | 16px | Default padding / stack gap |
| `lg` | `--space-lg` | 24px | Section padding, card grids |
| `xl` | `--space-xl` | 32px | Page padding on desktop |
| `2xl` | `--space-2xl` | 48px | Major section breaks |
| `3xl` | `--space-3xl` | 64px | Marketing rhythm |

Appearance preset aliases (`--theme-space-compact`, `--theme-space-normal`,
`--theme-control-height`) stay for `theme-*` utilities.

---

## 5. Radius and elevation

Radius tiers (CSS variables in `:root`; Tailwind additive keys where noted):

| Token | CSS variable | Tailwind | Value | Use |
|---|---|---|---|---|
| xs | `--radius-xs` | custom CSS only | 6px | Small inline badges in custom CSS |
| sm | `--radius-sm` | `rounded-sm` | 8px | Chips, small controls |
| md | `--radius-md` | `rounded-md` | 10px | Compact controls |
| lg | `--radius-lg` (`--radius`) | `rounded-lg` | 12px | Buttons, inputs, tabs |
| surface | `--radius-surface` (`--theme-surface-radius`) | `rounded-surface` (also `rounded-2xl`) | 16px | Cards, panels |
| surface-lg | `--radius-surface-lg` (`--theme-large-surface-radius`) | `rounded-surface-lg` | 20px | Large panels, hero cards |
| full | `--radius-full` | `rounded-pill` / `rounded-full` | 9999px | Pills, avatars, round icon buttons |

Elevation tiers (CSS variables; additive Tailwind `shadow-card|popover|dialog`):

| Token | Tailwind | Use |
|---|---|---|
| `--shadow-card` | `shadow-card` | Resting cards and panels |
| `--shadow-popover` | `shadow-popover` | Menus, popovers, dropdowns, toasts |
| `--shadow-dialog` | `shadow-dialog` | Modals and dialogs |

Dark mode deepens alpha only. High contrast sets all three shadows (and
`--theme-elevation-surface`) to `none` and relies on `border-medium` edges.

---

## 6. Motion

| Token | Value | Use |
|---|---|---|
| `--dur-fast` | 120ms | Hover/press color feedback, small toggles |
| `--dur-med` | 200ms | Standard enter/exit, fades |
| `--dur-slow` | 320ms | Larger transitions, panels |
| `--ease-standard` | `cubic-bezier(0.22, 1, 0.36, 1)` | Default curve for entrances and hovers |
| `--ease-enter` | `cubic-bezier(0, 0, 0.2, 1)` | Elements entering (decelerate) |
| `--ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` | Elements leaving (accelerate) |

Tailwind utilities: `duration-fast|med|slow`, `ease-standard|enter|exit`.
Legacy `duration-theme-fast|normal` come from the appearance preset.

`prefers-reduced-motion: reduce` collapses `--dur-fast/med/slow` to `0.01ms`
at the token level; bespoke keyframe animations (`.message-enter`, `.diya-orb*`,
`.skeleton`, `.shimmer`, `.auth-brand-panel::after`, `.rotate`, scroll
transitions, view transitions) each have their own reduced-motion guard.
Never rely on motion alone to convey state; always gate decorative motion with
`motion-safe:` or a media query.

---

## 7. Focus ring

- `--focus-ring-width`: 2px (3px in `html.high-contrast`)
- `--focus-ring-color`: `--ring-primary` (graphite in light, celadon in dark)
- `--focus-ring-offset`: 2px
- Global `:focus-visible` outline uses these tokens; the shared `Button` uses
  `focus-visible:ring-2 focus-visible:ring-text-primary focus-visible:ring-offset-2`.
- Pointer focus on text fields is intentionally quiet
  (`html[data-input-modality='pointer']`); keyboard focus stays visible at 2px
  (3px high-contrast).
- Never remove a focus indicator without an equivalent visible replacement.

---

## 8. Theming and token parity

| Mode | Selector / mechanism | Token source |
|---|---|---|
| Light (default) | `html` block in `style.css` | `:root` ramps + `html` semantic aliases; runtime `defaultTheme` inline props on `<html>` |
| Dark | `.dark` class (`html.dark`) | `.dark` block in `style.css`; runtime `darkTheme` |
| High contrast light/dark | `html.high-contrast` (+ `.dark`) | `packages/client/src/theme/themes/highContrast.ts` inline props + `html.high-contrast` block in `style.css` (shadows none, 3px focus ring, selection inversion, prose/border remaps) |
| Embedded widget scope | `.gizmo` / `.gizmo.dark` | Local overrides of text/surface/border tokens |

Parity rules when adding a token:

1. Define it in `:root` (or the foundation block) for light.
2. Override it in `.dark` if it is mode-dependent (shadows already are).
3. Override it in `html.high-contrast` if depth/focus/opacity would fail there.
4. If it is a themeable color, add it to `createTailwindColors.js` and both
   `packages/client/src/theme/themes/{default,dark,highContrast}.ts` (registry
   parity is enforced by `packages/client/src/theme/semanticTokens.spec.ts`).
5. `packages/client/src/theme/tailwind.spec.js` pins the `--theme-*` defaults in
   `style.css` — do not rename those variables.

---

## 9. Icons

- Canonical package: **`lucide-react`**. The legacy `lucide` package is still
  imported in 27 files (15 of them mix both) — see the audit baseline below.
  New code imports from `lucide-react` (or `~/components/UiKit/icons`, which
  re-exports it); do not add `lucide` imports.
- Sizes: `size-4` (16px, inline/buttons), `size-5` (20px, default UI),
  `size-6` (24px, navigation), `size-7`/`size-8` (28–32px, empty states/hero).
  Legacy `.icon-sm|md|md-heavy|lg|xl|2xl` classes stay for existing callers.
- Decorative icons get `aria-hidden="true"`; icon-only buttons get an
  `aria-label` (or `sr-only` text). Meaningful icons carry a text label beside
  them.
- Icon color comes from `currentColor` (`text-text-secondary`, etc.), not a
  hard-coded fill.

---

## 10. Component rules

- Compose `@librechat/client` primitives before writing new markup:
  `Button` (variants: `default`, `submit`, `secondary`, `outline`, `subtle`,
  `ghost`, `destructive`, `link`, `choice`, `row-action`, `section-action`,
  `header-action`; sizes `sm`, `default`, `lg`, `icon*`), `Input`, `Textarea`,
  `Select*`, `Label`, `Dialog*`, `DropdownMenu*`, `Alert`, `Chip`, `Tag`,
  `EmptyState`, `Skeleton`, `Spinner`, `Tooltip`, `HoverCard`, `Tabs`.
- Local wrappers are fine when they add behavior or enforce a shared frame
  (`components/ui/*`, `components/Workspace/WorkspaceShell.tsx`).
- One primary action per view/section. Destructive actions use
  `variant="destructive"` and confirm with `ConfirmDialog`/`Dialog`.
- Labels are always associated (`Label htmlFor` + control `id`); errors use
  `aria-invalid` + `aria-describedby` pointing at the message.
- Don't hard-code widths that break 320–390px viewports; use `min-w-0`,
  `truncate`/`break-words` and wrap toolbars with `flex-wrap`.
- Keep interactive touch targets ≥ 44px on mobile (use `size-11`/`h-11` or
  padding; compact desktop controls may stay 36–40px).

---

## 11. Accessibility

- Target WCAG 2.2 AA. Text ≥ 4.5:1, large text and UI boundaries ≥ 3:1; axe
  `wcag2a`/`wcag2aa` critical/serious violations must be zero (e2e specs).
- Semantic landmarks (`main`, `nav`, `header`) and heading order (`h1` → `h2` → `h3`).
- Dialogs/menus come from Radix wrappers: focus trap, Escape to close, focus
  restored to the trigger.
- Status is never color-only: pair status color with text/icon and announce
  async state with `role="status"` / `aria-live="polite"`; errors use
  `role="alert"`.
- Respect `prefers-reduced-motion` (see §6), `forced-colors` (`.custom-icon-tint`
  override), and high-contrast modes.
- Icon-only controls need accessible names; decorative graphics `aria-hidden`.

---

## 12. Localization and RTL

- All user-facing copy goes through `useLocalize()` / `useTranslation()`; no
  concatenated sentences, no hard-coded English in shared components. Add keys
  to `client/src/locales/en/translation.json` and sync the other 57 locales via
  the existing i18n scripts.
- The UI Kit catalogue uses `com_ui_kit_*` keys with English `defaultValue`
  fallbacks so it renders before translations land (keys listed in
  `docs/UI-CATALOG.md`).
- Use logical spacing/position utilities (`ms-*`, `me-*`, `ps-*`, `pe-*`,
  `start-*`, `end-*`, `text-start`) instead of `ml/mr/left/right` where the
  layout should mirror in RTL; `dir="rtl"` is driven by the app language.
- Allow text to grow: avoid fixed heights on text containers, use
  `min-h-*`, `break-words` and wrapping flex rows. Locale tests cover key parity;
  native review remains a human step.
- Numbers, dates and currency go through `Intl.*` / existing formatters, not
  string templates.

---

## 13. Mobile and touch

- Breakpoints follow Tailwind defaults (`sm` 640, `md` 768, `lg` 1024,
  `xl` 1280). The app shell switches to the mobile drawer below 768px
  (`mobile.css` `.nav` rules, `useSidebarState`).
- No horizontal overflow at 390px (e2e checks on `/` and `/ui-kit`).
- Hover-only affordances need a focus/touch equivalent (e.g. message timestamps
  reveal on `:focus-visible`; `.hover-button` is always visible ≤1024px).
- Touch targets ≥ 44px; keep primary actions within thumb reach and avoid
  precision drags on mobile.
- Prefer `min-h-dvh`/`h-full` with `min-h-0` scroll regions over fixed heights.

---

## 14. State patterns

| State | Pattern |
|---|---|
| Loading | `role="status"` + `Spinner` (`aria-hidden`), or layout-shaped `Skeleton` (`aria-hidden`) while the first page loads; set `aria-busy` on the region when it owns the data |
| Empty | `EmptyState` with icon, title, one-line description and at most one action |
| Error | `Alert variant="error"` (`role="alert"`) with a specific message and a `Retry` button when retry is possible; field errors inline via `aria-describedby` |
| Success | `Alert variant="success"` or a toast (`role="status"`); transient confirmations don't block work |
| Disabled / busy | `disabled` plus `opacity-50`/`aria-busy`; pending buttons show a spinner and keep their width |
| Partial / degraded | Say what is missing and what still works (e.g. fallback data) instead of failing silently |

`WorkspaceShell` composes loading/error/empty for workspace surfaces.

---

## 15. Content tone

- Sentence case for headings, buttons and labels ("Save changes", not "Save Changes").
- Plain verbs that name the outcome: "Delete conversation", "Retry", "Copy link".
- Errors state what happened and the next step, without blame or exclamation
  marks: "Couldn't save your changes. Check your connection and try again."
- Empty states explain the value and the next action in one short sentence.
- No jargon or internal identifiers in user-facing copy; keep numbers/units
  consistent and localize them.
- Marketing headlines may use the display serif; product UI stays in Manrope.

---

## 16. Drift audit

```bash
node scripts/ui-audit.mjs                 # report, always exits 0
node scripts/ui-audit.mjs --top 20        # more files per category
node scripts/ui-audit.mjs --json          # machine-readable
node scripts/ui-audit.mjs --check         # exits 1 on palette/hex/lucide findings
node scripts/ui-audit.mjs --include-tests # include *.spec/*.test and __tests__
```

Scans `client/src/components` (override with `--root <dir>`) for `.ts/.tsx/.js/.jsx/.mjs/.cjs/.css`,
excluding tests unless `--include-tests`. `--check` gates raw palette utilities,
inline hex colors, legacy `lucide` imports and files mixing `lucide` +
`lucide-react`; Recoil/Jotai counts are informational because the migration is
in progress.

### Baseline — 2026-12-20, branch `b1`

`node scripts/ui-audit.mjs --top 15` (1,144 non-test files). Feature agents were
editing concurrently during this pass, so the live counts drift; re-run the
script for current numbers. The `UiKit` files themselves report zero findings.

| Category | Baseline |
|---|---|
| Raw Tailwind palette classes | **182** occurrences in **40** files |
| Inline hex colors | **27** occurrences in **7** files |
| `lucide` (legacy) imports | **27** imports in **27** files |
| `lucide-react` imports | **418** imports in **403** files |
| Files mixing `lucide` + `lucide-react` | **15** files |
| `recoil` imports | **146** imports in **144** files |
| `jotai` imports | **101** imports in **91** files |
| Files mixing `recoil` + `jotai` | **12** files |

Top raw-palette files (sweep candidates):

| Count | File |
|---|---|
| 24 | `client/src/components/SidePanel/Agents/Tools/items/icons.ts` |
| 16 | `client/src/components/Files/VectorStore/VectorStorePreview.tsx` |
| 12 | `client/src/components/Files/FileList/FilePreview.tsx` |
| 12 | `client/src/components/Sharing/PrincipalAvatar.tsx` |
| 12 | `client/src/components/SidePanel/Builder/AssistantSelect.tsx` |
| 11 | `client/src/components/Files/FileList/UploadFileModal.tsx` |
| 11 | `client/src/components/SidePanel/Builder/Images.tsx` |
| 10 | `client/src/components/Chat/Messages/Content/DialogImage.tsx` |
| 6 | `client/src/components/Files/FileList/FileListItem2.tsx` |
| 5 | `client/src/components/Chat/Input/Files/ImagePreview.tsx` |
| 5 | `client/src/components/Files/FileList/FileListItem.tsx` |
| 4 | `client/src/components/Auth/AuthLayout.tsx` |
| 4 | `client/src/components/Chat/Input/Files/SourceIcon.tsx` |
| 4 | `client/src/components/Chat/Messages/Content/CodeAnalyze.tsx` |
| 4 | `client/src/components/SharePoint/SharePointPickerDialog.tsx` |

Top inline-hex files: `ExportPdf/PrintDocument.tsx` (15),
`Chat/Input/Files/DragDropOverlay.tsx` (3), `ui/BaanzonMark.tsx` (3),
`Chat/Messages/Content/Parts/Reasoning.tsx` (2),
`Files/VectorStore/VectorStorePreview.tsx` (2),
`Artifacts/ArtifactCodeEditor.tsx` (1), `Files/FilesSectionSelector.tsx` (1).

Feature files are owned by other agents in this pass; the lists above are the
follow-up sweep. New files (including `UiKit`) must keep all four counts at zero.
