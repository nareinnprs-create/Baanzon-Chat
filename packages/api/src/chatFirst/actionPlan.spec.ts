import { CHAT_FIRST_ACTION_TOOL_NAMES } from 'librechat-data-provider';
import { planChatFirstExecution } from './execute';

const plan = (body: Record<string, unknown>) => planChatFirstExecution(body);

describe('chat-first action planner', () => {
  it('plans today and habit actions', () => {
    expect(plan({ command: 'today' })).toMatchObject({
      ok: true,
      toolId: 'today',
      toolName: CHAT_FIRST_ACTION_TOOL_NAMES.today,
      input: { action: 'summary' },
    });
    expect(plan({ command: 'habit', prompt: 'add Drink water' })).toMatchObject({
      ok: true,
      toolId: 'today',
      input: { action: 'habit_create', title: 'Drink water' },
    });
    expect(plan({ command: 'habit', prompt: 'done Drink water' })).toMatchObject({
      ok: true,
      input: { action: 'habit_checkin', title: 'Drink water' },
    });
    expect(plan({ command: 'habit' })).toMatchObject({ input: { action: 'habit_list' } });
  });

  it('plans India core workspaces', () => {
    expect(plan({ command: 'scan', prompt: 'Invoice total 500' })).toMatchObject({
      toolId: 'document-ai',
      toolName: CHAT_FIRST_ACTION_TOOL_NAMES['document-ai'],
      input: { action: 'ocr', text: 'Invoice total 500' },
    });
    expect(plan({ command: 'documents' })).toMatchObject({ input: { action: 'list' } });
    expect(plan({ command: 'redact', prompt: 'Aadhaar 1234 5678 9012' })).toMatchObject({
      toolId: 'trust',
      input: { action: 'redact', text: 'Aadhaar 1234 5678 9012' },
    });
    expect(plan({ command: 'verify-citations', prompt: 'Claim [1]' })).toMatchObject({
      toolId: 'trust',
      input: { action: 'verify_citations' },
    });
    expect(plan({ command: 'hinglish', prompt: 'mujhe kal exam hai' })).toMatchObject({
      toolId: 'language',
      input: { action: 'transform', mode: 'hinglish', targetLanguage: 'hi' },
    });
    expect(plan({ command: 'translate', prompt: 'to hi: hello' })).toMatchObject({
      toolId: 'language',
      input: { action: 'transform', mode: 'standard', targetLanguage: 'hi', text: 'hello' },
    });
    expect(plan({ command: 'send-whatsapp', prompt: '9876543210 Hello there' })).toMatchObject({
      toolId: 'messaging',
      input: { action: 'send', channel: 'whatsapp', to: '9876543210', text: 'Hello there' },
    });
    expect(plan({ command: 'plans' })).toMatchObject({
      toolId: 'payments',
      input: { action: 'plans' },
    });
    expect(plan({ command: 'upi', prompt: 'student-weekly' })).toMatchObject({
      toolId: 'payments',
      input: { action: 'upi_create', planId: 'student-weekly' },
    });
    expect(plan({ command: 'template', prompt: 'invoice' })).toMatchObject({
      toolId: 'templates',
      input: { action: 'search', q: 'invoice' },
    });
    expect(
      plan({ command: 'template-update', prompt: 'tpl-1', args: { title: 'New title' } }),
    ).toMatchObject({
      toolId: 'templates',
      input: { action: 'update', templateId: 'tpl-1', title: 'New title' },
    });
    expect(plan({ command: 'template-delete', prompt: 'tpl-1' })).toMatchObject({
      toolId: 'templates',
      input: { action: 'delete', templateId: 'tpl-1' },
    });
    expect(
      plan({
        toolId: 'templates',
        args: { action: 'update', templateId: 'tpl-1', patch: { content: 'Hi' } },
      }),
    ).toMatchObject({
      input: { action: 'update', templateId: 'tpl-1', patch: { content: 'Hi' } },
    });
    expect(
      plan({ toolId: 'templates', args: { action: 'template_delete', templateId: 'tpl-1' } }),
    ).toMatchObject({
      input: { action: 'delete', templateId: 'tpl-1' },
    });
    expect(plan({ command: 'expert', prompt: 'GST CA' })).toMatchObject({
      toolId: 'experts',
      input: { action: 'search', q: 'GST CA' },
    });
    expect(plan({ command: 'digilocker' })).toMatchObject({
      toolId: 'india-connectors',
      input: { action: 'status', provider: 'digilocker' },
    });
    expect(plan({ command: 'india-connectors' })).toMatchObject({
      input: { action: 'list' },
    });
    expect(plan({ command: 'low-data', prompt: 'on' })).toMatchObject({
      toolId: 'offline',
      input: { action: 'low_data_set', enabled: true },
    });
    expect(plan({ command: 'clear-cache' })).toMatchObject({
      toolId: 'offline',
      input: { action: 'cache_clear' },
    });
  });

  it('plans student, medical and engineering packs', () => {
    expect(plan({ command: 'semester' })).toMatchObject({
      toolId: 'student',
      input: { action: 'semester_summary' },
    });
    expect(plan({ command: 'course', prompt: 'add Physics' })).toMatchObject({
      input: { action: 'course_add', name: 'Physics' },
    });
    expect(plan({ command: 'exam', prompt: 'JEE Physics' })).toMatchObject({
      input: { action: 'exam_generate', exam: 'JEE', subject: 'Physics' },
    });
    expect(plan({ command: 'exam-attempt', prompt: 'set-1 {"q1":"A"}' })).toMatchObject({
      input: { action: 'exam_attempt', setId: 'set-1', answers: { q1: 'A' } },
    });
    expect(plan({ command: 'job-add', prompt: 'TCS Engineer' })).toMatchObject({
      input: { action: 'job_add', company: 'TCS', role: 'Engineer' },
    });
    expect(plan({ command: 'resume', prompt: 'Final year CSE student' })).toMatchObject({
      input: { action: 'resume_build' },
    });
    expect(plan({ command: 'viva-start', prompt: 'case-1' })).toMatchObject({
      toolId: 'medical',
      input: { action: 'viva_start', caseId: 'case-1' },
    });
    expect(plan({ command: 'viva-grade', prompt: 'case-1 {"q1":"A"}' })).toMatchObject({
      toolId: 'medical',
      input: { action: 'viva_grade', caseId: 'case-1', answers: { q1: 'A' } },
    });
    expect(plan({ command: 'lab-report', prompt: 'Ohm law' })).toMatchObject({
      toolId: 'engineering',
      input: { action: 'lab_report', experiment: 'Ohm law' },
    });
    expect(plan({ command: 'solve', prompt: '2+2' })).toMatchObject({
      input: { action: 'solve', problem: '2+2' },
    });
    expect(plan({ command: 'dsa', prompt: 'arrays' })).toMatchObject({
      input: { action: 'coding_practice', topic: 'arrays' },
    });
  });

  it('plans research, founder and SME business packs', () => {
    expect(plan({ command: 'paper', prompt: 'add Solar cells' })).toMatchObject({
      toolId: 'research-studio',
      input: { action: 'paper_add', title: 'Solar cells' },
    });
    expect(plan({ command: 'matrix' })).toMatchObject({
      input: { action: 'matrix' },
    });
    expect(plan({ command: 'bibtex', prompt: 'export ris' })).toMatchObject({
      input: { action: 'bibtex_export', format: 'ris' },
    });
    expect(plan({ command: 'bibtex', prompt: 'import @article{a}' })).toMatchObject({
      input: { action: 'bibtex_import', text: '@article{a}' },
    });
    expect(plan({ command: 'originality', prompt: 'Some thesis text' })).toMatchObject({
      input: { action: 'originality', text: 'Some thesis text' },
    });
    expect(plan({ command: 'validate-idea', prompt: 'Rural fintech' })).toMatchObject({
      toolId: 'founder',
      input: { action: 'validate', idea: 'Rural fintech' },
    });
    expect(plan({ command: 'dpr', prompt: 'Dairy farm' })).toMatchObject({
      toolId: 'founder',
      input: { action: 'business_plan', idea: 'Dairy farm' },
    });
    expect(plan({ command: 'schemes' })).toMatchObject({
      toolId: 'founder',
      input: { action: 'schemes' },
    });
    expect(plan({ command: 'invoice', prompt: '2 x 500 to Sharma' })).toMatchObject({
      toolId: 'business',
      toolName: CHAT_FIRST_ACTION_TOOL_NAMES.business,
      input: {
        action: 'invoice_create',
        docType: 'invoice',
        customerName: 'Sharma',
        lineItems: [expect.objectContaining({ qty: 2, rate: 500 })],
      },
    });
    expect(plan({ command: 'quotation', prompt: '1000 to Rao' })).toMatchObject({
      input: { action: 'invoice_create', docType: 'quotation' },
    });
    expect(plan({ command: 'po', prompt: '1000 to Rao' })).toMatchObject({
      input: { action: 'invoice_create', docType: 'po' },
    });
    expect(plan({ command: 'udhaar', prompt: 'add c1 500' })).toMatchObject({
      input: { action: 'udhaar_add', customerId: 'c1', amount: 500 },
    });
    expect(plan({ command: 'expense', prompt: 'Sharma 500' })).toMatchObject({
      input: { action: 'expense_add', vendor: 'Sharma', amount: 500 },
    });
    expect(plan({ command: 'bill-scan', prompt: 'Bill total 250' })).toMatchObject({
      input: { action: 'bill_scan', text: 'Bill total 250' },
    });
    expect(plan({ command: 'wa-reply', prompt: 'When will it arrive?' })).toMatchObject({
      input: { action: 'wa_copilot', intent: 'reply', message: 'When will it arrive?' },
    });
    expect(plan({ command: 'invoice-pay', prompt: 'inv-1 500 upi' })).toMatchObject({
      input: { action: 'invoice_payment', invoiceId: 'inv-1', amount: 500 },
    });
  });

  it('plans core workspace features', () => {
    expect(plan({ command: 'project', prompt: 'Website' })).toMatchObject({
      toolId: 'projects',
      input: { action: 'create', name: 'Website' },
    });
    expect(plan({ command: 'project' })).toMatchObject({ input: { action: 'list' } });
    expect(plan({ command: 'knowledge-search', prompt: 'col-1 solar' })).toMatchObject({
      toolId: 'knowledge',
      input: { action: 'retrieve', collectionId: 'col-1', query: 'solar' },
    });
    expect(plan({ command: 'prompt', prompt: 'Weekly report' })).toMatchObject({
      toolId: 'prompts',
      input: { action: 'save', name: 'Weekly report' },
    });
    expect(plan({ command: 'remember', prompt: 'Prefers Hindi' })).toMatchObject({
      toolId: 'memories',
      input: { action: 'remember', text: 'Prefers Hindi' },
    });
    expect(plan({ command: 'forget', prompt: 'lang' })).toMatchObject({
      toolId: 'memories',
      input: { action: 'forget', key: 'lang' },
    });
    expect(plan({ command: 'schedule-delete', prompt: 'sch-1' })).toMatchObject({
      toolId: 'schedules',
      input: { action: 'delete', scheduleId: 'sch-1' },
    });
    expect(plan({ command: 'files' })).toMatchObject({
      toolId: 'files',
      input: { action: 'list' },
    });
    expect(plan({ command: 'file-attach', prompt: 'notes.pdf' })).toMatchObject({
      toolId: 'files',
      input: { action: 'attach', name: 'notes.pdf' },
    });
    expect(plan({ command: 'notifications-read' })).toMatchObject({
      toolId: 'notifications',
      input: { action: 'mark_all_read' },
    });
    expect(plan({ command: 'usage' })).toMatchObject({
      toolId: 'insights',
      input: { action: 'usage' },
    });
    expect(plan({ command: 'personalize-set', prompt: 'Be concise' })).toMatchObject({
      toolId: 'personalization',
      input: { action: 'update_profile', customInstructions: 'Be concise' },
    });
    expect(plan({ command: 'agent', prompt: 'Tutor' })).toMatchObject({
      toolId: 'agents',
      input: { action: 'create_agent', name: 'Tutor' },
    });
    expect(plan({ command: 'skills' })).toMatchObject({
      toolId: 'agents',
      input: { action: 'list_skills' },
    });
    expect(plan({ command: 'generate-image', prompt: 'A sunrise over Ganga' })).toMatchObject({
      toolId: 'image-editor',
      toolName: CHAT_FIRST_ACTION_TOOL_NAMES['image-editor'],
      input: { action: 'generate', prompt: 'A sunrise over Ganga' },
    });
    expect(plan({ command: 'search', prompt: 'IPL schedule' })).toMatchObject({
      toolId: 'web-search',
      toolName: CHAT_FIRST_ACTION_TOOL_NAMES['web-search'],
      input: { action: 'search', query: 'IPL schedule' },
    });
    expect(plan({ command: 'code', prompt: 'print(2+2)' })).toMatchObject({
      toolId: 'code-interpreter',
      toolName: CHAT_FIRST_ACTION_TOOL_NAMES['code-interpreter'],
      input: { action: 'run', code: 'print(2+2)' },
    });
    expect(plan({ command: 'files-search', prompt: 'invoices' })).toMatchObject({
      toolId: 'file-search',
      toolName: CHAT_FIRST_ACTION_TOOL_NAMES['file-search'],
      input: { action: 'search', query: 'invoices' },
    });
    expect(plan({ command: 'call', prompt: 'physics' })).toMatchObject({
      toolId: 'voice',
      toolName: CHAT_FIRST_ACTION_TOOL_NAMES.voice,
      input: { action: 'start', topic: 'physics' },
    });
    expect(plan({ command: 'billing' })).toMatchObject({
      toolId: 'billing',
      input: { action: 'status' },
    });
    expect(plan({ command: 'api-key', prompt: 'CI' })).toMatchObject({
      toolId: 'developer',
      toolName: CHAT_FIRST_ACTION_TOOL_NAMES.developer,
      input: { action: 'create_api_key', name: 'CI' },
    });
    expect(plan({ command: 'webhook', prompt: 'https://example.com/hook' })).toMatchObject({
      input: { action: 'create_webhook', url: 'https://example.com/hook' },
    });
    expect(plan({ command: 'mcp-run', prompt: 'files list_files {"limit":5}' })).toMatchObject({
      toolId: 'mcp',
      input: {
        action: 'run_tool',
        serverName: 'files',
        toolName: 'list_files',
        args: { limit: 5 },
      },
    });
    expect(plan({ command: 'export', prompt: 'markdown conv-1' })).toMatchObject({
      toolId: 'export',
      input: { action: 'conversation', conversationId: 'conv-1', format: 'markdown' },
    });
    expect(plan({ command: 'role', prompt: 'student' })).toMatchObject({
      toolId: 'role',
      input: { action: 'set', role: 'student' },
    });
    expect(plan({ command: 'admin', prompt: 'audit 20' })).toMatchObject({
      toolId: 'admin',
      input: { action: 'audit_summary', limit: 20 },
    });
  });

  it('returns validation errors for missing required action inputs', () => {
    expect(plan({ command: 'invoice', prompt: 'no amount' })).toMatchObject({
      ok: false,
      code: 'VALIDATION',
    });
    expect(plan({ command: 'send-whatsapp', prompt: 'only-number' })).toMatchObject({
      ok: false,
      code: 'VALIDATION',
    });
    expect(plan({ command: 'solve' })).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect(plan({ command: 'role', prompt: 'alien' })).toMatchObject({
      ok: false,
      code: 'VALIDATION',
    });
    expect(plan({ command: 'export', prompt: 'docx conv-1' })).toMatchObject({
      ok: false,
      code: 'VALIDATION',
    });
    expect(plan({ command: 'template-delete' })).toMatchObject({
      ok: false,
      code: 'VALIDATION',
    });
  });

  it('keeps the original dedicated tools working', () => {
    expect(plan({ command: 'study', prompt: 'Photosynthesis' })).toMatchObject({
      toolId: 'study',
      toolName: 'study_create_set',
    });
    expect(plan({ command: 'image', prompt: 'remove background' })).toMatchObject({
      toolId: 'image-editor',
      toolName: 'image_edit',
    });
    expect(plan({ command: 'voice', prompt: 'physics' })).toMatchObject({
      toolId: 'voice',
      toolName: 'voice_open_guide',
    });
    expect(plan({ command: 'api', prompt: 'show usage' })).toMatchObject({
      toolId: 'developer',
      toolName: 'developer_get_usage',
    });
  });
});
