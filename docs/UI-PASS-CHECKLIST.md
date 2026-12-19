# UI Visual & Accessibility Pass — Human Checklist

The code-level sweeps (img alts, aria labels on the newest features, keyboard
handlers on menus/dialogs, motion-safe animation guards) came back clean. What
remains is the human pass on real devices that no automated sweep can replace.
Work through this list top to bottom; file anything that feels off.

## Automated checks done (2026-12-19, branch `b1`)

Automated browser/test passes cover (not a substitute for the human items
below):

- Data Lab: Ask / natural-language query, CSV/JSON file import, saved views
  (including empty state) — spec + route tests (`DataLabView.spec.tsx`,
  `parse.spec.ts`, NL query route test)
- Workflow: eval model picker / eval transport, pause/resume, tool/custom
  built-ins — `WorkflowView.spec.tsx`, `localExecutor.spec.ts`
- Recap and Recall: reactive transcript, authenticated fetch, retry/error states
  — `transcript.spec.ts`, `recall/index.spec.ts`, Recall button specs
- Search: recent queries + type filter in the command palette
- Report content: dialog + message/recap entry points — `ReportContentDialog.spec.tsx`,
  `HoverButtons.spec.tsx`; agent report/block — `agentBlocks.spec.js`, `v1.spec.js`
- Deep Research: gated demo fallback and unavailable/retry state — client specs
- Locale parity: 58 locale files (en + 57 non-English) key-synced

**Still unchecked (physical / human only):** real devices (iOS Safari, Android
Chrome), screen readers (VoiceOver / TalkBack), `prefers-reduced-motion` on a
real device, touch targets, contrast on device, and all boxes below.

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
      `template`, etc.) or the clear unsupported message when none matches;
      pause/resume works (automated coverage: `WorkflowView.spec.tsx`,
      `localExecutor.spec.ts`; physical check still open)
- [ ] /voice — start a session (real mic), transcript renders, end call clean
- [ ] /canvas — open an artifact, edit, version history, split view
- [ ] /data-lab — import a CSV/JSON file or ask in natural language, chart +
      table + filter + derive render, saved views save/restore/delete and show
      the empty state (automated coverage done; physical check still open)
- [ ] /deep-research — start a run; progress reflects SearXNG-backed search
      (demo fallback is gated to dev/test or `VITE_DEEP_RESEARCH_DEMO=true`;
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
- Feature labels all resolve through the translation system (58 locales: en + 57 synced non-English; new strings natively translated in 12 languages)
- Aurora pulse falls still under reduced motion (motion-safe guards)
