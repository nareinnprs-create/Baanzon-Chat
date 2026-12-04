/**
 * White-label print document for a conversation.
 *
 * Export is a print view rather than a server-side renderer: the app already
 * has the brand tokens, Manrope and the emblem, so printing the conversation
 * gives a document that looks like Baanzon without adding a headless browser to
 * a pod that already runs Mongo, SearXNG, a scraper and the voice sidecar. The
 * browser's "Save as PDF" produces the file.
 *
 * Everything interpolated is escaped: message text is model output and user
 * input, and this string becomes a document we hand to `window.open`.
 */
export interface PrintableMessage {
  id: string;
  text: string;
  isCreatedBy?: string | null;
}

export interface PrintableConversation {
  title: string;
  exportedAt: string;
  messages: PrintableMessage[];
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

const STYLES = `
  @font-face {
    font-family: Manrope;
    font-style: normal;
    font-weight: 400;
    src: url('/assets/fonts/Manrope-400.woff2') format('woff2');
  }
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: Manrope, Inter, system-ui, sans-serif;
    color: #303438;
    background: #ffffff;
    font-size: 11pt;
    line-height: 1.55;
  }
  header { display: flex; align-items: center; gap: 10px; border-bottom: 1px solid #D8DCD8; padding-bottom: 10px; }
  header img { width: 26px; height: 26px; }
  .wordmark { font-weight: 700; letter-spacing: 0.16em; font-size: 11pt; }
  .tag { font-size: 8pt; letter-spacing: 0.28em; color: #707778; }
  h1 { font-size: 17pt; margin: 18px 0 4px; letter-spacing: -0.01em; }
  .meta { color: #707778; font-size: 9pt; margin: 0 0 18px; }
  .turn { margin: 0 0 14px; page-break-inside: avoid; }
  .role { font-size: 8pt; letter-spacing: 0.12em; text-transform: uppercase; color: #707778; margin-bottom: 3px; }
  .body { white-space: pre-wrap; word-wrap: break-word; }
  .assistant .body { padding-left: 10px; border-left: 2px solid #B7D6C3; }
  footer { margin-top: 22px; border-top: 1px solid #D8DCD8; padding-top: 8px; color: #707778; font-size: 8pt; }
`;

export function buildPrintableHtml(conversation: PrintableConversation): string {
  const turns = conversation.messages
    .map((message) => {
      const isAssistant = message.isCreatedBy === 'assistant';
      const role = isAssistant ? 'Baanzon' : 'You';
      return `<section class="turn ${isAssistant ? 'assistant' : 'user'}">
        <div class="role">${escapeHtml(role)}</div>
        <div class="body">${escapeHtml(message.text)}</div>
      </section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(conversation.title)}</title>
<style>${STYLES}</style>
</head>
<body>
<header>
  <img src="/assets/brand-mark.png" alt="" />
  <span class="wordmark">BAANZON</span><span class="tag">CHAT</span>
</header>
<h1>${escapeHtml(conversation.title)}</h1>
<p class="meta">Exported ${escapeHtml(conversation.exportedAt)}</p>
${turns}
<footer>Baanzon Chat &middot; AI That Moves With You. &middot; OPRAIZ Technology Pvt Ltd</footer>
</body>
</html>`;
}
