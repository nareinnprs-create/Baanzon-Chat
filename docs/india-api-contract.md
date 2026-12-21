# India-First + Role Packs API Contract (2026-12-22)

All routes are JSON, authenticated by the existing `requireJwtAuth` middleware, and mounted by the parent under `/api/india`.
Each route file lives in `api/server/routes/india/<group>.js`, exports an Express router, and is mounted at `/api/india`.
All persistence uses the generic user-scoped store added in `packages/data-schemas/src/methods/india.ts`
(`db.createIndiaRecord`, `db.listIndiaRecords`, `db.getIndiaRecord`, `db.updateIndiaRecord`,
`db.deleteIndiaRecord`, `db.countIndiaRecords`). Use a unique `kind` namespace per feature.

## Core group (`api/server/routes/india/core.js`)
- `GET /language/languages` → `{ languages: [{ code, name, nativeName, script, tts }] }`
- `POST /language/detect` `{ text }` → `{ language, script, confidence, hinglish }`
- `POST /language/transform` `{ text, targetLanguage, mode?: 'standard'|'hinglish'|'transliterate' }` → `{ text, language, mode, sourceLanguage }`
- `GET /messaging/status` → `{ channels: [{ channel, configured, mode, webhookPath }] }`
- `POST /messaging/:channel/webhook` (public or signed; verify token if env configured) → `{ ok, conversationId, reply }`
- `POST /messaging/send` `{ channel, to, text }` → `{ ok, messageId, mode }`
- `GET /messaging/conversations` → `{ conversations }`
- `GET /messaging/conversations/:id/messages` → `{ messages }`
- `GET /today?timezone=` → `{ dateKey, timezone, greeting, sections: { tasks, habits, study, business, research, reminders, notifications }, summary }`
- `GET /habits`, `POST /habits` `{ title, cadence, targetPerWeek? }`, `POST /habits/:id/checkin` → `{ habit }`
- `GET /documents`, `DELETE /documents/:id`
- `POST /documents/ocr` `{ text?, imageBase64?, imageUrl?, fileName?, language? }` → `{ document }` (document includes `id, type, title, text, fields, tables, piiRedacted, confidence, createdAt`)
- `POST /documents/:id/actions` `{ action: 'study'|'expense'|'task'|'invoice' }` → `{ ok, result }`
- `GET /trust/settings`, `PUT /trust/settings` `{ noTraining, piiRedaction, dataResidency, auditLog }`
- `POST /trust/redact` `{ text }` → `{ text, redactions }`
- `GET /trust/audit?limit=` → `{ entries }`
- `POST /trust/citations/verify` `{ text, sources? }` → `{ citations, disclaimers, flags, trustScore }`

## Commerce group (`api/server/routes/india/commerce.js`)
- `GET /payments/plans` → `{ plans }` (INR student/family/SME micro-credit packs)
- `POST /payments/upi/create` `{ planId?, amountInr, purpose? }` → `{ ok, payment, upiUri, qrPayload, mode }`
- `POST /payments/upi/verify` `{ paymentId, providerTxnId? }` → `{ ok, payment }`
- `GET /payments/transactions`, `GET /payments/credits`
- `GET /india-connectors`, `GET /india-connectors/:provider/status`, `POST /india-connectors/:provider/connect`, `POST /india-connectors/:provider/disconnect`, `POST /india-connectors/:provider/execute`
- `GET /templates?category=&role=&q=`, `GET /templates/:id`, `POST /templates/:id/apply` `{ fields? }`
- `GET /marketplace/experts?role=&q=`, `GET /marketplace/experts/:id`, `POST /marketplace/experts/:id/rate` `{ rating, review? }`, `POST /marketplace/experts/:id/book` `{ topic, slot? }`

## Student / Medical / Engineering group (`api/server/routes/india/student.js`)
- `GET/POST /student/semester/courses`, `PATCH/DELETE /student/semester/courses/:id`, `GET /student/semester/summary`
- `POST /student/exam-prep/generate` `{ exam, subject, topic?, count?, negativeMarking? }`, `GET /student/exam-prep`, `POST /student/exam-prep/:id/attempt` `{ answers }`, `GET /student/exam-prep/analytics`
- `GET/POST /student/placement/jobs`, `PATCH /student/placement/jobs/:id`, `POST /student/placement/resume` `{ name, skills, projects, experience?, targetRole? }`, `POST /student/placement/mock-interview` `{ role, mode? }`
- `GET/POST /student/medical/cases`, `POST /student/medical/cases/:id/attempt` `{ answers }`, `GET /student/medical/reference?q=`
- `POST /student/engineering/lab-report`, `POST /student/engineering/viva`, `POST /student/engineering/solve`, `GET/POST /student/engineering/coding-practice`

## Research / Founder group (`api/server/routes/india/research.js`)
- `GET/POST /research/papers`, `PATCH/DELETE /research/papers/:id`, `GET /research/matrix`, `POST /research/papers/import` `{ format: 'bibtex'|'ris', content }`, `GET /research/papers/export?format=bibtex|ris`
- `GET/POST /research/thesis/chapters`, `PATCH/DELETE /research/thesis/chapters/:id`, `POST /research/thesis/chapters/:id/comments`, `POST /research/thesis/originality` `{ text }`, `POST /research/thesis/format` `{ text, style }`
- `POST /founder/validate` `{ idea, market?, currency? }`, `POST /founder/business-plan` `{ idea, includeFinancials? }`, `POST /founder/schemes/match` `{ profile }`, `GET /founder/schemes`

## SME Business group (`api/server/routes/india/business.js`)
- `POST /business/whatsapp-copilot` `{ intent: 'reply'|'product'|'campaign'|'review'|'order_status', message?, context?, language? }`
- `GET/POST /business/invoices`, `GET/PATCH /business/invoices/:id`, `POST /business/invoices/:id/payment` `{ amount, method?, reference? }`, `GET /business/invoices/:id/export?format=csv|xml`, `GET /business/reports`
- `GET/POST /business/customers`
- `GET /business/udhaar`, `POST /business/udhaar/entries` `{ customerId, type: 'credit'|'payment', amount, note?, dueAt? }`, `POST /business/udhaar/reminders` `{ customerId, language? }`
- `GET/POST /business/expenses`, `POST /business/expenses/from-bill` `{ text?, imageBase64? }`, `GET /business/cashflow`

## Client routes to be wired by the parent
`/today`, `/document-ai`, `/trust`, `/language`, `/messaging`, `/payments`, `/templates`, `/experts`, `/india-connectors`,
`/student`, `/medical`, `/engineering`, `/research`, `/founder`, `/business`.

## Integration rules for subagents
- Do not edit shared registry files: `api/server/index.js`, `api/server/routes/index.js`, `packages/api/src/index.ts`,
  `packages/data-provider/**`, `packages/data-schemas/**`, `client/src/routes/index.tsx`, `client/src/hooks/Nav/**`,
  `client/src/components/UnifiedSidebar/**`, `client/src/locales/**`, `package.json`, `package-lock.json`,
  `eslint.config.mjs`, `baanzon.yaml`. The parent wires these.
- Export your module from your own `packages/api/src/india/<group>/index.ts`; the parent adds the root barrel export.
- API route tests should mock `@librechat/api` if the parent barrel has not been built yet.
- External providers (WhatsApp, Telegram, UPI, OCR, DigiLocker, Tally, etc.) must use env configuration with a deterministic
  mock mode outside production and return explicit `configured`/`mode` fields. Never fake a live connection.
- No new root dependencies or lockfile changes. Reuse existing packages.
- UI text may use `localizeOrFallback(localize, 'com_ui_...', 'English fallback')`; do not edit locale files.
