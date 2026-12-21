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
