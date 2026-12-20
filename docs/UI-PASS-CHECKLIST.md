# UI Visual & Accessibility Pass — Human Checklist

The code-level sweeps (img alts, aria labels on the newest features, keyboard
handlers on menus/dialogs, motion-safe animation guards) came back clean. What
remains is the human pass on real devices that no automated sweep can replace.
Work through this list top to bottom; file anything that feels off.

## Automated checks done (2026-12-19, branch `b1`)

Automated browser/test passes cover (not a substitute for the human items
below):

- Data Lab: Ask / natural-language query, CSV/JSON/XLSX file import (lazy `xlsx`
  chunk), saved views (including empty state) — spec + route tests
  (`DataLabView.spec.tsx`, `parse.spec.ts`, NL query route test)
- Workflow: eval model picker / eval transport, pause/resume, tool/custom
  built-ins, custom HTTP tools with `{{variable}}` interpolation, `mcp` tool
  seam, editor custom-tools UI, `workflowExecutions` entitlement (402
  `cap_reached`, usage recorded, fail-open) — `WorkflowView.spec.tsx`,
  `state.spec.ts`, `localExecutor.spec.ts`, `engine.spec.ts`, `handlers.spec.js`
- Image usage: `/api/images/generate/usage` shares the generation entitlement
  check (legacy fallback) — `imageUsage.spec.ts`
- Recap and Recall: reactive transcript, authenticated fetch, retry/error states
  — `transcript.spec.ts`, `recall/index.spec.ts`, Recall button specs
- Search: recent queries + type filter in the command palette
- Report content: dialog + message/recap/Canvas/Artifacts entry points, Settings
  "My reports" status list — `ReportContentDialog.spec.tsx`,
  `HoverButtons.spec.tsx`, `CanvasWorkspace.spec.tsx`, `Artifacts.test.tsx`,
  `MyReports.spec.tsx`; agent report/block — `agentBlocks.spec.js`, `v1.spec.js`
- Deep Research: gated demo fallback and unavailable/retry state; hardened
  providers (SearXNG URL/format/timeout/degrade, LLM gateway) and live search —
  client specs, `providers.spec.ts`, `executor.search.spec.ts`,
  `deepResearch.test.js` (live pod check: SearXNG 200 / 45–46 results)
- Voice: dictation permission/cancel/unmount races, transient-429 quota, stale
  quota display, overlay Escape/focus/retry — `VoicePanel.spec.tsx`,
  `VoiceRealtime.spec.tsx`, `HeaderVoiceButton.spec.tsx`, `audio.spec.ts`,
  `useScribeRecording.spec.ts`
- Evals: bounded agent tool-calling loop (built-ins/MCP/action tools) —
  `invoker.spec.ts`, `evals.spec.js`; graph-only behaviors not reproduced
- Responsive/a11y e2e: `e2e/a11y-responsive.spec.ts` — 390×844 mobile, reduced
  motion, axe critical/serious none on public routes (`/`, `/login`,
  `/register`, `/plans`), keyboard-only login
- Responsive/a11y/keyboard/touch e2e (2026-12-20): `e2e/ui-responsive.spec.ts`
  — `/`, `/login`, `/register`, `/plans`, `/lucky-draw-rules`,
  `/forgot-password`, `/reset-password`, `/privacy`, `/terms` at 390×844,
  768×1024 and 1280×900; reduced motion (no running animations), no horizontal
  overflow, axe WCAG 2.0/2.1/2.2 A/AA critical/serious none at mobile and
  desktop, 44px touch-target assertions for primary controls (full sub-44px
  audit attached as JSON artifact), skip-link/tab-order/focus-indicator,
  login + registration keyboard flows, FAQ disclosure Enter/Space, language
  picker Enter, pricing cycle Space and arrow-key tests
- Visual smoke (2026-12-20): `e2e/ui-visual.spec.ts` — deterministic
  reduced-motion captures (fonts/images loaded, animations settled, stable
  layout, no uncaught page errors) for `/welcome`, `/login`, `/register`,
  `/plans`, `/lucky-draw-rules` at 390×844 and 1280×900 plus `/ui-kit` at
  1280×900; PNGs attached to the Playwright report/`e2e/test-results`. No
  committed pixel baselines yet — adding them needs a Linux CI
  `toHaveScreenshot` baseline pass (platform-specific rendering).
- UI Kit catalogue (`e2e/ui-system.spec.ts`): `/ui-kit` is registered as a
  public route to `~/components/UiKit` and passes specimen, overlay, axe and
  390px overflow checks in light and dark modes.
- Locale parity: 58 locale files (en + 57 non-English) key-synced; all 57 have
  native translations for the new keys.

**Automated findings resolved (2026-12-20, branch `b1`):**
- `/privacy` and `/terms` are served by the API server and mirrored by the e2e
  stub server; the marketing footer and registration consent links resolve.
- Marketing "Skip to content" focuses `#main-content` programmatically and the
  next Tab enters `<main>`.
- Touch targets: `/welcome` CTAs, `/plans` cycle radios / plan CTAs / credit
  packs, auth language select, password visibility toggles (`!size-11`), and
  registration consent label are all at least 44px.
- `/register` password fields use `autoComplete="new-password"`; axe
  `autocomplete-valid` is clean.
- `/plans` pricing radiogroup supports arrow-key navigation (Home/End/arrows)
  and Space toggling.
- `e2e` full run: 44 tests, 42 passed, 0 failed, 2 skipped before the UI Kit
  lazy-route wait fix; `ui-system` re-run covers the two UI Kit tests.

**Still unchecked (physical / human only):** real devices (iOS Safari, Android
Chrome), physical mic/voice hardware, screen readers (VoiceOver / TalkBack),
`prefers-reduced-motion` on a real device, touch feel on hardware, contrast on
device, and all boxes below. Automated touch/axe checks are viewport emulation
only and do not replace these.

## Devices & modes to cover

- Desktop 1440px + laptop 1280px + phone 390px (iOS Safari and Android Chrome)
- Light (Pearl) and dark (Deep Ocean) themes, plus system-follow on each device
- `prefers-reduced-motion: reduce` enabled once (everything must stay still)

## Core chat

- [ ] Send a message; pulse marker (header, left of the model selector) shows
      thinking during generation, success briefly after, then still
- [ ] Stop mid-stream; pulse returns to still; partial answer retained
- [ ] Regenerate / edit / copy / branch actions reachable by keyboard only
- [ ] Concurrent 2nd send shows the friendly "one message at a time" text
- [ ] Web search: ask a current-events question with the search tool active;
      answer cites live results

## Feature surfaces

- [ ] /workflow — save a draft, Run on server, steps tick through, history
      updates; tool/custom steps run through built-in handlers (`calculator`,
      `http_request`, `json_extract`, `date_format`, `template`), custom HTTP
      tools (editor tools section, `{{variable}}` interpolation) or the clear
      unsupported message when none matches; an `mcp` tool without a wired MCP
      runtime handler shows the clear error; pause/resume works (automated
      coverage: `WorkflowView.spec.tsx`, `state.spec.ts`, `localExecutor.spec.ts`,
      `engine.spec.ts`; physical check still open)
- [ ] /voice — start a session (real mic), grant/deny mic permission, cancel
      mid-dictation, unmount mid-recording; transient 429 does not show a false
      quota error; overlay Escape/focus/retry behave (automated coverage done;
      physical mic check still open)
- [ ] /canvas — open an artifact, edit, version history, split view; Report
      button opens the report dialog
- [ ] /data-lab — import a CSV/JSON/XLSX file or ask in natural language, chart
      + table + filter + derive render, saved views save/restore/delete and show
      the empty state (automated coverage done; physical check still open)
- [ ] /deep-research — start a run; progress reflects SearXNG-backed search
      (providers hardened: SearXNG URL/format/timeout/degrade, LLM gateway;
      demo fallback is gated to dev/test or `VITE_DEEP_RESEARCH_DEMO=true`;
      production without the backend shows the retryable unavailable state)
- [ ] /skills — tree view loads, create + edit round-trip
- [ ] Settings → General → Admin — Users page search + pagination; Billing
      payments; Providers
- [ ] Settings → Usage — plan tier + balance rows; "All" scope shows server
      totals; "Current" shows the open conversation

## Accessibility spot checks

- [ ] VoiceOver (iOS) / TalkBack (Android) reads the chat header, composer and
      message actions with sensible names
- [ ] Keyboard-only: tab through sidebar → composer → send → message actions;
      focus is never lost after sending
- [ ] Contrast on status/plan badges in both themes
- [ ] Touch targets on the mobile composer row ≥ 44px
- [ ] Toasts are announced (role=status) and dismissible

## Known-good (verified by code sweep this pass)

- Image alts present across auth, preview, search results, message content
- Feature labels all resolve through the translation system (58 locales: en + 57 synced non-English; all 57 have native translations for the new keys; human native review remains external)
- Aurora pulse falls still under reduced motion (motion-safe guards)
