# Chat-First All Actions — implementation contract (2026-12-25)

Every approved Track A (India / role packs), B (core workspace features) and C
(cross-cutting) action is callable from chat through one generic action tool per
workspace/group. Slash commands are planned deterministically in
`packages/api/src/chatFirst/actionPlan.ts` and executed by
`/api/chat-first/execute`.

## Shared handler interface

Create `packages/api/src/chatFirst/actions/types.ts` (parent owns it):

```ts
export interface ChatFirstActionContext {
  userId: string;
  req?: Record<string, unknown>;
  body?: Record<string, unknown>;
  env?: Record<string, string | undefined>;
  now?: () => Date;
}

export interface ChatFirstActionResult {
  ok?: boolean;
  title?: string;
  summary: string;
  data?: Record<string, unknown>;
  url?: string;
  code?: string;
  error?: string;
  clientAction?: { type: string; [key: string]: unknown };
}

export type ChatFirstActionHandler = (
  input: Record<string, unknown>,
  ctx: ChatFirstActionContext,
) => Promise<ChatFirstActionResult>;

export type ChatFirstActionHandlerMap = Record<string, ChatFirstActionHandler>;
```

Each action module exports `create...ActionHandlers(deps): ChatFirstActionHandlerMap`
keyed by **tool name** (e.g. `today_actions`). The handler switches on
`input.action` (string). Unknown actions return `{ ok: false, code: 'VALIDATION',
summary: 'Unknown action ...' }` or throw an Error with `.status = 400`.
Never fake success for an external provider; return the existing adapter's
`configured` / `mode` fields or a clear 503/501 error.

## Tool names, tool ids and actions

### A. India / role-pack (existing backends reused)

| Tool name                  | toolId             | Actions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ----------------- | ------------------------------------ |
| `today_actions`            | `today`            | `summary`, `habit_list`, `habit_create` ({title,cadence?,targetPerWeek?}), `habit_checkin` ({habitId?,title?,date?})                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `document_ai_actions`      | `document-ai`      | `list`, `ocr` ({text?,imageBase64?,fileName?,title?,redactPii?}), `action` ({documentId,documentAction:'study'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 'expense'            | 'task'            | 'invoice'}), `delete` ({documentId}) |
| `trust_actions`            | `trust`            | `get_settings`, `update_settings` ({...TrustSettings}), `redact` ({text}), `audit` ({limit?}), `verify_citations` ({text,sources?})                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `language_actions`         | `language`         | `languages`, `detect` ({text}), `transform` ({text,targetLanguage,mode:'standard'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 'hinglish'           | 'transliterate'}) |
| `messaging_actions`        | `messaging`        | `status`, `conversations` ({limit?}), `messages` ({conversationId}), `send` ({channel:'whatsapp'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 'telegram',to,text}) |
| `payments_actions`         | `payments`         | `plans` ({audience?}), `transactions`, `credits`, `upi_create` ({planId,amount?}), `upi_verify` ({transactionId,utr?})                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `templates_actions`        | `templates`        | `search` ({q?,category?,role?}), `get` ({templateId}), `apply` ({templateId,title?,prompt?}), `save` ({title,content,category?,role?})                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `experts_actions`          | `experts`          | `search` ({q?,role?}), `get` ({expertId}), `rate` ({expertId,rating,review?}), `book` ({expertId,slot?,notes?})                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `india_connectors_actions` | `india-connectors` | `list`, `status` ({provider}), `connect` ({provider,credentials?}), `disconnect` ({provider}), `execute` ({provider,action?,input?})                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `student_actions`          | `student`          | `semester_summary`, `course_list`, `course_add` ({name,code?,credits?,attendancePresent?,attendanceTotal?,marks?}), `course_update` ({courseId,patch}), `course_delete` ({courseId}), `exam_generate` ({exam,subject,count?,difficulty?,durationMinutes?,negativeMarking?}), `exam_list`, `exam_attempt` ({setId,answers}), `exam_analytics`, `exam_revision` ({exam,count?,weakTopics?}), `job_list`, `job_add` ({company,role,...}), `job_update` ({jobId,patch}), `resume_build` ({...}), `resume_export` ({name,...} or {resume}), `cover_letter` ({name,company,role?}), `mock_interview` ({...})                                          |
| `medical_actions`          | `medical`          | `cases` ({program?,q?}), `case_add` ({title,...}), `viva_start` ({caseId}), `viva_grade` ({caseId,answers}), `reference` ({q})                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `engineering_actions`      | `engineering`      | `lab_report` ({experiment,title?,branch?,...}), `viva` ({subject,topic?,count?}), `solve` ({problem/expression,...}), `coding_practice` ({track?,difficulty?,count?,topic?}), `coding_list`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `research_actions`         | `research-studio`  | `paper_list` ({limit?}), `paper_add` ({title,authors?,year?,...}), `paper_update` ({paperId,patch}), `paper_delete` ({paperId}), `matrix` ({topic?}), `bibtex_import` ({text,format?}), `bibtex_export` ({format?}), `chapter_list`, `chapter_add` ({title,...}), `chapter_update` ({chapterId,patch}), `chapter_delete` ({chapterId}), `comment_add` ({chapterId,text/body,...}), `originality` ({text,...}), `thesis_format` ({...})                                                                                                                                                                                                          |
| `founder_actions`          | `founder`          | `validate` ({idea,...}), `business_plan` ({idea/businessName,...}), `scheme_match` ({...profile}), `schemes`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `business_actions`         | `business`         | `wa_copilot` ({intent?,message?,context?,language?,tone?}), `invoice_list`, `invoice_create` ({docType?,customerName?,lineItems,...}), `invoice_get` ({invoiceId}), `invoice_update` ({invoiceId,patch}), `invoice_payment` ({invoiceId,amount,method?,reference?}), `invoice_export` ({invoiceId,format?}), `customer_list`, `customer_add` ({name,...}), `udhaar_list`, `udhaar_add` ({customerId,type?,amount,note?,dueAt?}), `udhaar_reminder` ({customerId,language?,businessName?}), `expense_list`, `expense_add` ({vendor,amount,...}), `bill_scan` ({text?,imageBase64?,fileName?,...}), `cashflow` ({period?}), `reports` ({period?}) |
| `offline_actions`          | `offline`          | `status`, `low_data_set` ({enabled}) → `clientAction:{type:'setLowData',enabled}`, `cache_clear` → `clientAction:{type:'clearCache'}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### B. Core workspace features

| Tool name                 | toolId             | Actions                                                                                                                                                                                                                                                                       |
| ------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------- |
| `projects_actions`        | `projects`         | `list`, `create` ({name,description?}), `get` ({projectId}), `update` ({projectId,patch}), `assign_conversation` ({projectId,conversationId}), `add_decision` ({projectId,text}), `delete` ({projectId})                                                                      |
| `knowledge_actions`       | `knowledge`        | `list`, `create` ({name,description?}), `get` ({collectionId}), `add_document` ({collectionId,fileId?,text?}), `retrieve` ({collectionId,query}), `delete` ({collectionId})                                                                                                   |
| `prompts_actions`         | `prompts`          | `list` ({limit?}), `save` ({name,prompt,description?,category?}), `use` ({promptId?,name?}), `delete` ({promptId?,groupId?})                                                                                                                                                  |
| `bookmarks_actions`       | `bookmarks`        | `list`, `add` ({conversationId?,messageId?,label?}), `remove` ({bookmarkId?,conversationId?,messageId?})                                                                                                                                                                      |
| `memories_actions`        | `memories`         | `list`, `remember` ({key?,text}), `forget` ({key}), `update_preferences` ({enabled?})                                                                                                                                                                                         |
| `schedules_actions`       | `schedules`        | `list`, `create` ({prompt,schedule/cron/runAt,name?,conversationId?}), `update` ({scheduleId,patch}), `delete` ({scheduleId}), `run_now` ({scheduleId})                                                                                                                       |
| `share_actions`           | `share`            | `list`, `get_link` ({conversationId}), `create` ({conversationId,targetId?,expiryHours?,password?}), `update` ({shareId,patch}), `revoke` ({shareId})                                                                                                                         |
| `files_actions`           | `files`            | `list` ({limit?}), `search` ({q}), `attach` ({fileId?,name?}), `delete` ({fileId})                                                                                                                                                                                            |
| `notifications_actions`   | `notifications`    | `list` ({limit?}), `unread_count`, `mark_read` ({notificationId}), `mark_all_read`, `delete` ({notificationId})                                                                                                                                                               |
| `insights_actions`        | `insights`         | `usage` ({range?}), `breakdown` ({range?})                                                                                                                                                                                                                                    |
| `personalization_actions` | `personalization`  | `get_profile`, `update_profile` ({...profile}), `list_styles`, `create_style` ({name,prompt/instructions}), `preview` ({text})                                                                                                                                                |
| `agents_actions`          | `agents`           | `list_agents`, `get_agent` ({agentId}), `create_agent` ({name,instructions,model?,description?}), `run_agent` ({agentId,prompt?}) → returns route `/c/new?agent_id=...` + `clientAction:{type:'runAgent',agentId,prompt}`, `list_skills`, `enable_skill` ({skillId,enabled?}) |
| `image_generate`          | `image-editor`     | single action `generate` ({prompt,size?,style?,negativePrompt?,seed?,referenceImage?})                                                                                                                                                                                        |
| `web_search_run`          | `web-search`       | single action `search` ({query,limit?})                                                                                                                                                                                                                                       |
| `code_run`                | `code-interpreter` | single action `run` ({code,language?,input?})                                                                                                                                                                                                                                 |
| `file_search_run`         | `file-search`      | single action `search` ({query,fileIds?,limit?})                                                                                                                                                                                                                              |
| `voice_realtime_actions`  | `voice`            | `start` ({topic?}) → `clientAction:{type:'openVoice',topic}`, `status`                                                                                                                                                                                                        |
| `billing_actions`         | `billing`          | `status`, `plans`                                                                                                                                                                                                                                                             |
| `developer_actions`       | `developer`        | `create_api_key` ({name}), `revoke_api_key` ({apiKeyId}), `list_webhooks`, `create_webhook` ({url,events?}), `submit_batch` ({input?})                                                                                                                                        |
| `mcp_actions`             | `mcp`              | `list_tools`, `list_servers`, `run_tool` ({serverName,toolName,args})                                                                                                                                                                                                         |
| `export_actions`          | `export`           | `conversation` ({conversationId?,format:'markdown'                                                                                                                                                                                                                            | 'json' | 'pdf'}) |
| `role_actions`            | `role`             | `set` ({role}) → `clientAction:{type:'setRole',role}`, `list`                                                                                                                                                                                                                 |
| `admin_actions`           | `admin`            | `audit_summary` ({limit?}), `users_lookup` ({q}), `retention_status` — all require admin role (`req.user.role === 'ADMIN'` or `req.user.isAdmin === true`), else return `{ok:false,code:'FORBIDDEN',summary:'Admin role required.'}`                                          |

## Slash commands (deterministic)

`/today` summary; `/habit add <title>` create, `/habit done <id|title>` checkin, `/habit` list.
`/scan <text>` OCR, `/documents` list, `/document-action <id> <action>`, `/document-delete <id>`.
`/trust` settings, `/redact <text>`, `/verify-citations <text>`, `/trust-audit`.
`/translate <text>`, `/hinglish <text>`, `/transliterate <text>`, `/language <text>`.
`/whatsapp` status, `/send-whatsapp <to> <text>`, `/send-telegram <to> <text>`, `/conversations`.
`/plans`, `/credits`, `/transactions`, `/upi <planId> [amount]`, `/upi-verify <transactionId> [utr]`.
`/template <q>`, `/template-apply <id>`, `/template-save <title> <content>`.
`/expert <q>`, `/expert-book <id> [slot]`.
`/india-connectors` list; `/digilocker`, `/nptel`, `/tally`, `/razorpay`, `/phonepe`, `/paytm`, `/zoho`, `/shiprocket`, `/delhivery`, `/swayam`, `/abc` → status for that provider; prompt `connect`/`execute` switches action.
`/semester`, `/attendance`, `/course add <name>`, `/course-list`, `/course-delete <id>`, `/exam <exam> <subject>`, `/exam-list`, `/exam-attempt <setId> <answers json>`, `/exam-analytics`, `/jobs`, `/job-add <company> <role>`, `/resume <text>`, `/mock-interview <role>`.
`/viva` cases, `/viva-start <caseId>`, `/viva-grade <caseId> <answers json>`, `/clinical-case <q>`, `/medical-reference <q>`.
`/lab-report <experiment>`, `/eng-viva <subject>`, `/solve <problem>`, `/dsa <topic>`.
`/paper` list, `/paper add <title>`, `/paper-delete <id>`, `/matrix`, `/bibtex import <text>` / `/bibtex export`, `/thesis` list, `/thesis add <title>`, `/thesis-comment <chapterId> <text>`, `/originality <text>`, `/format-thesis`.
`/validate-idea <idea>`, `/business-plan <idea>`, `/dpr <idea>`, `/schemes [profile]`.
`/wa-reply <message>`, `/wa-campaign <message>`, `/wa-product <message>`.
`/invoice <amount> [to <name>]`, `/quotation <amount> [to <name>]`, `/po <amount> [to <name>]`, `/invoices`, `/invoice-pay <id> <amount>`, `/invoice-export <id> [csv|xml]`, `/udhaar` list, `/udhaar add <customerId> <amount>`, `/udhaar-reminder <customerId>`, `/expense <vendor> <amount>`, `/expenses`, `/bill-scan <text>`, `/cashflow`, `/gst-report`.
`/offline`, `/low-data on|off`, `/clear-cache` (client applies `clientAction`).
`/project [name]`, `/project-assign <projectId> <conversationId>`, `/project-delete <projectId>`.
`/knowledge [name]`, `/knowledge-search <collectionId> <query>`, `/knowledge-delete <id>`.
`/prompt [name | text]`, `/prompt-use <id|name>`, `/prompt-delete <id>`.
`/bookmark [label]`, `/bookmarks`, `/bookmark-remove <id>`.
`/remember <text>`, `/forget <key>`, `/memories`.
`/schedule [prompt]`, `/schedule-delete <id>`, `/schedule-run <id>`.
`/share [conversationId]`, `/share-link <conversationId>`, `/share-revoke <id>`.
`/files`, `/file <query>`, `/file-attach <name>`, `/file-delete <id>`.
`/notifications`, `/notifications-read`, `/notification-delete <id>`.
`/insights`, `/usage`.
`/personalize`, `/personalize-set <text>`.
`/agent [name]`, `/agents`, `/skills`, `/skill-enable <id>`.
`/generate-image <prompt>`.
`/search <query>`.
`/code <code>`.
`/files-search <query>`.
`/call [topic]`.
`/billing`.
`/api-key <name>`, `/api-revoke <id>`, `/webhook <url>`, `/webhooks`, `/batch`.
`/mcp`, `/mcp-run <server> <tool> [json args]`.
`/export [markdown|json|pdf] [conversationId]`.
`/role <student|medical|engineering|research|business|sme>`.
`/admin <audit|users|retention> [arg]`.

`/invoice` now routes to `business` (Bharat Billing), not `office`; `/doc`
remains the Office command.

## Approval policy

Deterministic `/execute` returns `pendingApproval: true` with `approval` metadata
and **does not invoke the tool** unless the request carries `approved: true`.
Client shows Approve / Reject; Approve re-posts with `approved: true`, Reject
dismisses without side effects.

Action tools are approval-assessed by `input.action`:

- destructive: action contains `delete`, `remove`, `revoke`, `disconnect`, `reset`, `clear`, `cache_clear`; `admin_actions` mutating actions.
- payment: `upi_create`, `upi_verify`, `invoice_payment`, `expert_book`.
- send: `messaging_actions` `send`, `udhaar_reminder`.
- share: `share_actions` `create`/`update`.
- publish: action contains `publish`.
  Safe read/list/summary/status/search/export/plans/credits/transactions/cashflow/reports and ordinary create/update actions return `null`.

## Client cross-cutting requirements

- C-CF1 universal slash autocomplete/picker in composer (filtered by typed `/`).
- C-CF2 deterministic execution for every action (server planner + client local actions for role/offline).
- C-CF3 inline result cards + Open in workspace for every toolId.
- C-CF4 approval UI on the slash result card; server gate.
- C-CF5 role-aware auto-equipping: `resolveChatFirstToolNames({role})` merges role toolIds.
- C-CF6 multi-step slash workflows: `/cmd ... && /cmd2 ...` runs sequentially and renders each result.
- C-CF7 explicit approve/reject confirmation before payment/destructive.
- C-CF8 save chat result to Today/Tasks/Study/Templates via `ChatResultActions`.
- C-CF9 attachment auto-routing: PDFs/office docs route to `document-ai` when no explicit tool matches.
- C-CF10 audit history view from `/api/chat-first/audit` (new route `/chat-first/audit`).
