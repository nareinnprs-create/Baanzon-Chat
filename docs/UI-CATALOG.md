# Baanzon Chat UI Catalog

Inventory of shared primitives, workspace surfaces and recurring patterns, plus
the migration list produced by `scripts/ui-audit.mjs`. Token definitions and
rules live in [`docs/UI-SYSTEM.md`](./UI-SYSTEM.md).

---

## 1. Shared primitives — `@librechat/client`

Exported from `packages/client/src/components/index.ts` (and `packages/client/src/svgs`).
These are the first choice for every feature surface.

### Actions and navigation

| Primitive | Notes |
|---|---|
| `Button` | cva variants: `default` (inverted), `submit` (accent), `secondary`, `outline`, `subtle`, `ghost`, `destructive`, `link`, `choice`, `row-action`, `section-action`, `header-action`; sizes `sm`, `default`, `lg`, `icon`, `icon-sm`, `icon-xs`, `icon-theme`, `theme`; shapes `default`, `theme`, `round` |
| `IconButton` | Square icon-only control with required accessible label |
| `CheckboxButton` | Checkbox rendered as a pill/button row |
| `AnimatedTabs`, `Tabs` | Tab strips (Radix Tabs) |
| `Pagination` | Page controls for lists/tables |
| `Breadcrumb` | Hierarchical navigation |
| `DisclosureChevron` | Expand/collapse chevron affordance |
| `Accordion`, `Collapsible` | Disclosure sections (Radix) |

### Forms and inputs

| Primitive | Notes |
|---|---|
| `Input`, `Textarea`, `TextareaAutosize` | Share `fieldBase`/`fieldControl` (`lc-field`) from `Field.ts` |
| `SecretInput` | Password/secret field with reveal control |
| `InputNumber`, `InputOTP`, `InputCombobox` | Specialized inputs |
| `Label` | `default` and `section` (eyebrow) variants |
| `FieldMessage` | Field-level helper/error text |
| `Select`, `SelectTrigger`, `SelectContent`, `SelectItem`, `SelectValue`, `SelectGroup`, `SelectLabel`, `SelectSeparator` | Radix Select wrapper |
| `Combobox`, `ControlCombobox`, `MultiSelect`, `MultiSearch`, `SelectDropDown`, `Dropdown`, `DropdownPopup`, `InputWithDropdown`, `FilterInput`, `AnimatedSearchInput` | Selection and search controls |
| `Checkbox`, `Radio`, `Switch`, `Slider`, `FileUpload` | Boolean/range/upload controls |

### Feedback and status

| Primitive | Notes |
|---|---|
| `Alert` | Variants `info`, `success`, `warning`, `error`, `neutral`; `role="alert"` by default (pass `role="status"` for non-urgent) |
| `Chip` | Tones `neutral|info|success|warning|error`; sizes `sm|md|theme`; shapes `round|theme` |
| `Tag` | Removable filter/status tag, same tones as Chip |
| `Toast` | App-level Radix toast host (severity colors + popover shadow) |
| `EmptyState` | Icon, optional title, description, single action |
| `Skeleton` | Pulse placeholder |
| `Spinner` | Accessible SVG spinner (`aria-hidden`, `role="presentation"`) |
| `Progress`, `UsageMeter`, `SegmentedMeter` | Progress/usage visualization |
| `Tooltip`, `HoverCard`, `InfoHoverCard`, `QuestionMark` | Contextual help |

### Overlays and surfaces

| Primitive | Notes |
|---|---|
| `Dialog`, `DialogTrigger`, `DialogContent`, `DialogHeader`, `DialogFooter`, `DialogTitle`, `DialogDescription`, `DialogClose`, `DialogButton` | Radix Dialog on `surface-dialog`, `--shadow-dialog` |
| `OriginalDialog`, `DialogTemplate`, `OGDialogTemplate`, `AlertDialog`, `ConfirmDialog` | Higher-level dialog shells; `ConfirmDialog` for destructive confirmations |
| `DropdownMenu*` | Radix dropdown menu on `surface-primary`, `shadow-md` |
| `Resizable` | Resizable panel groups |
| `Avatar`, `SplitText`, `PixelCard`, `MorphIcon` | Visual atoms |
| `DataTable`, `VirtualizedDataTable` | Table primitives (`DataTable/DataTable.tsx`) |
| `FormInput`, `ThemeSelector`, `TemplateGallery`, `TimePicker`, `AnimatedSearchInput` | Higher-level composites |

### Icons

| Module | Notes |
|---|---|
| `lucide-react` | Canonical icon source |
| `~/components/UiKit/icons` | Re-export of `lucide-react` for new code; do not add `lucide` (legacy) imports |

---

## 2. App-local shared UI

| Module | Role |
|---|---|
| `client/src/components/UiKit/UiKitView.tsx` | Living specimen catalogue: buttons, inputs/selects, chips/tags, cards/elevation, dialog + menu previews, empty/loading/error/success states, type scale, color tokens, spacing/radius/motion, icon sizes |
| `client/src/components/Workspace/WorkspaceShell.tsx` | Shared workspace frame: header, tabs, optional side rail, scroll region, loading/error/empty states (`loading`, `error`, `onRetry`, `empty`, `emptyIcon`, `emptyAction`) |
| `client/src/components/ui/*` | `Button`/`FieldMessage` re-exports, `Collapse`, `CustomIcon`, `PanelFooter`, `PanelContent`, `TermsAndConditionsModal`, `AdminSettingsDialog`, `LocalizedDateRangePicker`, `Skeleton`/`SkeletonRows`, `BaanzonMark` |
| `client/src/components/ui/index.ts` | Barrel for the above |

The legacy global class aliases in `style.css` (`.btn-neutral`, `.custom-btn`,
`.text-token-*`, `.border-token-*`, `.icon-*`, `.popover-ui`, `.select-item`,
`.markdown*`, `.prose*`, `.shimmer`, `.skeleton`) are supported for existing
callers only — see `docs/UI-SYSTEM.md` §1.

---

## 3. Workspace and feature surfaces

Source directories under `client/src/components` (non-test `.ts/.tsx` counts at
the time of writing):

| Surface | Files | Entry / notes |
|---|---|---|
| `Workspace` | 2 | `WorkspaceShell` frame shared by workspace-style views |
| `DataLab` | 28 | `/data-lab` — ask/import, saved views, charts + table |
| `DeepResearch` | 19 | `/deep-research` — progress, retry/unavailable state |
| `Workflow` | 15 | `/workflow` — editor, runs/history, tools |
| `Skills` | 57 | `/skills`, `/skills/new`, `/skills/:id` — tree, editor, viewer |
| `Canvas` | 20 | `/canvas` — artifact editing, versions, report dialog |
| `Projects` | 12 | `/projects`, `/projects/:projectId` |
| `Knowledge` | 13 | `/knowledge`, `/knowledge/:collectionId` |
| `Voice` | 22 | `/voice` — realtime session, overlay, dictation |
| `Insights` | 6 | `/insights` |
| `Pricing` | 5 | `/pricing` (in-app) |
| `Marketing` | 4 | `/welcome`, `/plans`, `/lucky-draw-rules` (public) |
| `LuckyDraw` | 2 | `/lucky-draw` |
| `Admin`, `Tenant`, `System`, `AIProviders`, `Trust`, `Feedback` | 6 / 4 / 2 / 1 / 2 / 7 | Admin/settings surfaces |
| `Auth` | 19 | `/login`, `/register`, password reset, 2FA |
| `Chat` | 446 | Conversation view, composer, message parts, model menus |
| `Messages` | 36 | Rendered message content (markdown, code, Mermaid) |
| `SidePanel` | 236 | Agents builder, tools, files |
| `Nav` | 156 | Sidebar and settings tabs |
| `Files`, `Sharing`, `SharePoint`, `Share` | 24 / 18 / 2 / 8 | File and sharing dialogs |
| `Artifacts`, `ExportPdf`, `Audio`, `Atelier`, `Aurora`, `Appearance`, `CommandPalette`, `Bookmarks`, `Banners`, `Brand`, `Conversations`, `Endpoints`, `InConversationFind`, `Input`, `MCP`, `MCPUIResource`, `Notifications`, `OAuth`, `Plugins`, `Prompts`, `Tools`, `UnifiedSidebar`, `Variables`, `Web` | — | Supporting features; see directory `index.ts` barrels |

---

## 4. Patterns

- **Workspace frame**: `WorkspaceShell` (title, description, icon, actions,
  tabs, optional sidebar, `loading`/`error`/`empty`). Feature views pass
  semantic-token content; no per-view shell duplication.
- **Overlays**: `Dialog`/`ConfirmDialog` for blocking tasks and destructive
  confirmations; `DropdownMenu` for action menus; `Select` for form choice;
  `Tooltip` for short hints. All restore focus and close on Escape.
- **Forms**: `Label` + `Input`/`Textarea`/`Select` + `FieldMessage`; errors use
  `aria-invalid` and `aria-describedby`; disabled controls use the primitive's
  `disabled` state.
- **Status**: `Chip`/`Tag`/`Alert` tones (`neutral`, `info`, `success`,
  `warning`, `error`) always include a text label.
- **Async states**: `role="status"` + `Spinner` or `Skeleton` while loading,
  `EmptyState` when empty, `Alert variant="error"` + retry when failed.
- **Elevation**: resting card `shadow-card`, menu/popover `shadow-popover`,
  modal `shadow-dialog`; high contrast replaces shadows with borders.
- **Motion**: `duration-fast|med|slow` + `ease-standard|enter|exit`; decorative
  animation gated for reduced motion.

---

## 5. Migration list

### 5.1 Route and translation keys (parent-owned files)

- **Route**: add `/ui-kit` in `client/src/routes/index.tsx` as a **public**
  top-level lazy route (same level as `/welcome` and `/plans`) pointing at
  `~/components/UiKit` (`UiKitView` default export). Keeping it outside
  `AuthLayout` lets unauthenticated Playwright/axe runs cover it; if it must be
  authenticated, move the e2e spec alongside authenticated routes instead.
  `e2e/ui-system.spec.ts` skips the catalogue tests while the route is absent.
- **Translation keys** used by `UiKitView` with English `defaultValue`
  fallbacks (add to `client/src/locales/en/translation.json`, then sync the
  other 57 locales with the i18n scripts):
  - `com_ui_kit_title` — "UI Kit"
  - `com_ui_kit_subtitle` — "Shared primitives, semantic tokens and states. Every specimen below uses theme roles only, so it follows light, dark and high-contrast modes."
  - `com_ui_kit_buttons` — "Buttons"
  - `com_ui_kit_inputs` — "Inputs and selects"
  - `com_ui_kit_badges` — "Badges and chips"
  - `com_ui_kit_cards` — "Cards and elevation"
  - `com_ui_kit_overlays` — "Dialogs and popovers"
  - `com_ui_kit_states` — "Empty, loading and error states"
  - `com_ui_kit_typography` — "Typography scale"
  - `com_ui_kit_colors` — "Color tokens"
  - `com_ui_kit_spacing` — "Spacing scale"
  - `com_ui_kit_radius` — "Radius scale"
  - `com_ui_kit_motion` — "Motion"
  - `com_ui_kit_icons` — "Icons"

### 5.2 Raw Tailwind palette classes — baseline 182 in 40 files

Run `node scripts/ui-audit.mjs --top 20` for the live list (feature files are
edited concurrently, so counts move; baseline captured 2026-12-20 on `b1`).
Top offenders at baseline:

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
| 4 | `client/src/components/Chat/Input/Files/SourceIcon.tsx` |
| 4 | `client/src/components/Chat/Messages/Content/CodeAnalyze.tsx` |

Sweep rule: replace `bg-gray-*`/`bg-white` → `bg-surface-*`; `text-gray-*` /
`text-white` / `text-black` → `text-text-*` / `text-text-inverted` /
`text-text-on-status`; `border-gray-*` → `border-border-*`; `red/green/amber/blue-*`
status colors → `status-*` roles; brand/icon colors → `accent-primary` /
`brand-celadon` or a semantic token. Icon assets that carry fixed brand colors
(e.g. provider/tool glyph maps) should move colors into tokens or a documented
brand asset exception.

### 5.3 Inline hex colors — baseline 27 in 7 files

| Count | File | Notes |
|---|---|---|
| 15 | `client/src/components/ExportPdf/PrintDocument.tsx` | Print stylesheet — needs print-safe token literals or a dedicated print token block |
| 3 | `client/src/components/Chat/Input/Files/DragDropOverlay.tsx` | Replace with semantic surface/text roles |
| 3 | `client/src/components/ui/BaanzonMark.tsx` | Brand mark SVG fills — use `currentColor` or `--bc-*` tokens |
| 2 | `client/src/components/Chat/Messages/Content/Parts/Reasoning.tsx` | Replace with text/surface tokens |
| 2 | `client/src/components/Files/VectorStore/VectorStorePreview.tsx` | Same sweep as palette classes |
| 1 | `client/src/components/Artifacts/ArtifactCodeEditor.tsx` | Editor theme color |
| 1 | `client/src/components/Files/FilesSectionSelector.tsx` | Replace with border/surface token |

### 5.4 Icons — `lucide` → `lucide-react`

- 27 legacy `lucide` imports in 27 files; 15 files import from both packages.
- Rule: change `from 'lucide'` to `from 'lucide-react'` (or
  `from '~/components/UiKit/icons'`). Both packages are pinned at `^0.525.0`, so
  names match; remove the duplicate import when a file mixes both.
- Files mixing both (highest priority, 15): `Agents/AgentDetail.tsx`,
  `Agents/AgentDetailContent.tsx`, `Chat/Input/InFlightSteers.tsx`,
  `Chat/Input/SteerMenu.tsx`, `Chat/Menus/Endpoints/components/EndpointModelItem.tsx`,
  `Chat/Menus/Endpoints/components/ModelSpecItem.tsx`,
  `Chat/Messages/Content/DialogImage.tsx`,
  `Chat/Messages/Content/Parts/Summary.tsx`,
  `Chat/Messages/Content/Parts/Thinking.tsx`, `Chat/Messages/HoverButtons.tsx`,
  `Messages/Content/Mermaid/MermaidDialog.tsx`,
  `Messages/Content/Mermaid/MermaidHeader.tsx`,
  `Messages/Content/Mermaid/ZoomControls.tsx`,
  `Sharing/GenericGrantAccessDialog.tsx`, `Skills/display/SkillFileViewer.tsx`.
- Legacy-only files also on the sweep: `Artifacts/DownloadArtifact.tsx`,
  `Chat/Input/CollapseChat.tsx`, `Chat/Messages/MinimalHoverButtons.tsx`,
  `Messages/Content/ActionButton.tsx`, `Messages/Content/CopyButton.tsx`,
  plus the remaining 12 reported by the audit.

### 5.5 Client state — Recoil → Jotai

- 146 `recoil` imports in 144 files vs 101 `jotai` imports in 91 files; 12 files
  import both (baseline 2026-12-20, `b1`). Follow the ownership rule in `CLAUDE.md`: new state is Jotai;
  convert one atom plus all readers/writers together; feature-owned state moves
  to Jotai inside the feature; app-global atoms consumed by a feature are passed
  in through props/context instead of reached for via `~/store`.
- Mixed-import files (audit with `node scripts/ui-audit.mjs --top 20`):
  `Chat/Input/ChatForm.tsx` (3 imports), `Chat/ChatView.tsx`,
  `Chat/Input/InFlightSteers.tsx`, `Chat/Input/PendingSteerChips.tsx`,
  `Chat/Input/SkillsCommand.tsx`,
  `Chat/Messages/Content/ApprovalContext.tsx`,
  `Chat/Messages/MessageParts.tsx`, `Chat/Messages/MessagesView.tsx`,
  `Chat/Presentation.tsx`, `Messages/ContentRender.tsx`,
  `Nav/SettingsTabs/ToggleSwitch.tsx`, `Share/ShareView.tsx`.

### 5.6 CSS legacy status

Done in this pass (see `docs/UI-SYSTEM.md` §1): unused `.btn-primary` /
`.btn-secondary` / `.btn-small` removed; `.btn-neutral`, `select`,
`:focus-visible`, `.azure-bg-color` and prose links moved onto tokens;
duplicate `--provider-*` declarations dropped from `.dark`; focus ring, type,
spacing, radius, motion and high-contrast parity tokens added.

Deferred (safe to keep, do not extend): `.custom-btn`, `.text-token-*`,
`.border-token-*`, `.bg-token-surface-secondary`, `.icon-*`, `.popover-ui`,
`.select-item`, `.animate-popover*`, duplicate `.markdown` blocks in
`style.css`, `.prose` overrides, `.ios-wiggle`/`.ghost-badge`/`.badge-icon`.
