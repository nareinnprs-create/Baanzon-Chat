import { getChatFirstToolIdForToolName, type ChatFirstToolId } from 'librechat-data-provider';

const GUIDANCE: Partial<Record<ChatFirstToolId, string>> = {
  study:
    'You have Baanzon Study tools. Call study_create_set to build a study plan, quiz and flashcards when the user asks to study, revise or practice.',
  tasks:
    'You have Baanzon Tasks tools. Call task_create for reminders and tasks, task_list to review them, and task_complete when asked to finish one.',
  office:
    'You have Baanzon Office tools. Call office_create_document with kind doc, slides or sheet to create presentations, documents, reports, invoices or spreadsheets.',
  'audio-overviews':
    'You have Baanzon Audio Overview tools. Call audio_overview_create when the user asks for a podcast or audio overview.',
  'image-editor':
    'You have the Baanzon image_edit tool. Call it for image edits when a source file id is available; otherwise tell the user to open the Image Editor.',
  'browser-agent':
    'You have Baanzon Browser Agent tools. Browser actions create a pending run that the user must approve in the Browser Agent workspace before browser_execute_step runs.',
  connectors:
    'You have Baanzon Connector tools for connected apps. Use read/search tools freely; sending or creating external events needs user approval.',
  collaboration:
    'You have Baanzon Collaboration tools. Use them to list or create shared rooms and add comments.',
  'data-lab':
    'You have Baanzon Data Lab tools. Call data_lab_analyze to compute row/column statistics for CSV or text data.',
  'deep-research':
    'You have Baanzon Deep Research tools. Call deep_research_create to turn a topic into a structured research plan.',
  canvas:
    'You have Baanzon Canvas tools. Call canvas_create_draft to create a long-form draft and link to the Canvas workspace.',
  voice:
    'You have Baanzon Live Voice guidance. Call voice_open_guide when the user asks to start or configure a voice session.',
  workflow:
    'You have Baanzon Workflow tools. Use workflow_list to review automations and workflow_create to create one.',
  developer:
    'You have Baanzon Developer tools. Use developer_list_api_keys for API keys and developer_get_usage for usage totals; never reveal secrets. The developer_actions tool handles create_api_key, revoke_api_key, list_webhooks, create_webhook and submit_batch.',
  today:
    'You have Baanzon Today actions via today_actions. Use summary for the daily brief and habit_list, habit_create and habit_checkin for habits.',
  'document-ai':
    'You have Baanzon Document AI actions via document_ai_actions. Use list, ocr, action (study, expense, task or invoice) and delete for Indian documents.',
  trust:
    'You have Baanzon Trust & Privacy actions via trust_actions. Use get_settings, update_settings, redact, audit and verify_citations.',
  language:
    'You have Baanzon Language actions via language_actions. Use languages, detect and transform (standard, hinglish or transliterate).',
  messaging:
    'You have Baanzon Messaging actions via messaging_actions. Use status, conversations and messages to read; send (WhatsApp or Telegram) needs approval.',
  payments:
    'You have Baanzon Payments actions via payments_actions. Use plans, credits and transactions for read-only info; upi_create and upi_verify need approval.',
  templates:
    'You have Baanzon Templates actions via templates_actions. Use search, get, apply and save for Indian templates.',
  experts:
    'You have Baanzon Expert Agents actions via experts_actions. Use search, get, rate and book; booking needs approval. Manage bookings with bookings, booking_status (requested/confirmed/completed/cancelled plus paymentStatus/leadStatus), booking_reschedule and booking_cancel.',
  'india-connectors':
    'You have Baanzon India Connector actions via india_connectors_actions. Use list, status, connect, disconnect and execute for DigiLocker, NPTEL, Tally, Razorpay, PhonePe, Paytm, Zoho, Shiprocket, Delhivery, SWAYAM and ABC.',
  student:
    'You have Baanzon Student actions via student_actions. Use semester_summary, course_*, exam_* (including exam_revision for weak-topic sets), job_*, resume_build, resume_export, cover_letter and mock_interview for semesters, exams and placements.',
  medical:
    'You have Baanzon Medical Viva actions via medical_actions. Use cases, case_add, viva_start, viva_grade and reference for clinical cases and viva practice.',
  engineering:
    'You have Baanzon Engineering Lab actions via engineering_actions. Use lab_report and lab_templates (optional templateId/branch) for lab work, viva for oral practice, solve and convert_units for STEM problems and unit conversion, and coding_practice, coding_list and coding_judge for DSA practice and output checking.',
  'research-studio':
    'You have Baanzon Research Studio actions via research_actions. Use paper_*, matrix, bibtex_import, bibtex_export, chapter_*, comment_add, originality and thesis_format.',
  founder:
    'You have Baanzon Founder Studio actions via founder_actions. Use validate, business_plan, scheme_match and schemes for startup validation, DPRs and government schemes.',
  business:
    'You have Baanzon SME Business actions via business_actions. Use wa_copilot, invoice_*, customer_*, udhaar_*, expense_*, bill_scan, cashflow and reports; invoice_payment and udhaar_reminder need approval.',
  offline:
    'You have Baanzon Offline actions via offline_actions. Use status, low_data_set and cache_clear; client actions are returned for the app to apply.',
  projects:
    'You have Baanzon Projects actions via projects_actions. Use list, create, get, update, assign_conversation, add_decision and delete.',
  knowledge:
    'You have Baanzon Knowledge actions via knowledge_actions. Use list, create, get, add_document, retrieve and delete.',
  prompts:
    'You have Baanzon Prompts actions via prompts_actions. Use list, save, use and delete for reusable prompts.',
  bookmarks:
    'You have Baanzon Bookmarks actions via bookmarks_actions. Use list, add and remove for bookmarked messages.',
  memories:
    'You have Baanzon Memories actions via memories_actions. Use list, remember, forget and update_preferences.',
  schedules:
    'You have Baanzon Scheduled Prompts actions via schedules_actions. Use list, create, update, delete and run_now.',
  share:
    'You have Baanzon Share actions via share_actions. Use list and get_link to read; create, update and revoke manage share links and need approval.',
  files:
    'You have Baanzon Files actions via files_actions. Use list, search, attach and delete for user files.',
  notifications:
    'You have Baanzon Notifications actions via notifications_actions. Use list, unread_count, mark_read, mark_all_read and delete.',
  insights:
    'You have Baanzon Insights actions via insights_actions. Use usage and breakdown for usage analytics.',
  personalization:
    'You have Baanzon Personalization actions via personalization_actions. Use get_profile, update_profile, list_styles, create_style and preview.',
  agents:
    'You have Baanzon Agents & Skills actions via agents_actions. Use list_agents, get_agent, create_agent, run_agent, list_skills and enable_skill.',
  'web-search':
    'You have the Baanzon web_search_run tool. Call it with action search and a query for live web search.',
  'code-interpreter':
    'You have the Baanzon code_run tool. Call it with action run and code (plus optional language and input) for the code interpreter.',
  'file-search':
    'You have the Baanzon file_search_run tool. Call it with action search and a query to search the user’s files.',
  billing:
    'You have Baanzon Billing actions via billing_actions. Use status and plans for subscription and billing info.',
  mcp: 'You have Baanzon MCP actions via mcp_actions. Use list_tools, list_servers and run_tool for connected MCP servers.',
  export:
    'You have Baanzon Export actions via export_actions. Use conversation with format markdown, json or pdf to export a chat.',
  role: 'You have Baanzon Role Preset actions via role_actions. Use list and set to switch the user role preset.',
  admin:
    'You have Baanzon Admin actions via admin_actions. Use audit_summary, users_lookup and retention_status; these require an admin user.',
};

export function buildChatFirstInstructions(toolNames: readonly string[]): string {
  const ids = new Set<ChatFirstToolId>();
  for (const name of toolNames) {
    const id = getChatFirstToolIdForToolName(name);
    if (id != null) {
      ids.add(id);
    }
  }
  if (ids.size === 0) {
    return '';
  }
  const lines = ['## Baanzon Chat-First tools'];
  for (const id of ids) {
    const line = GUIDANCE[id];
    if (line) {
      lines.push(`- ${line}`);
    }
  }
  lines.push(
    '- Prefer calling the matching tool instead of only describing what the user could do. After a tool returns a result, summarize it and mention the workspace where the user can continue.',
  );
  return lines.join('\n');
}
