import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BrandKit } from 'librechat-data-provider';
import type { ExportDocument } from './types';
import { DEFAULT_APP_TITLE } from '~/utils';
import { useLocalize } from '~/hooks';

/** Fonts that can actually draw Indic scripts; a brand font alone cannot. */
const SCRIPT_FALLBACKS =
  "'Noto Sans', 'Noto Sans Devanagari', 'Noto Sans Tamil', 'Noto Sans Telugu', 'Noto Sans Bengali', 'Noto Sans Gujarati', 'Noto Sans Kannada', 'Noto Sans Malayalam', 'Noto Sans Gurmukhi', 'Noto Sans Oriya'";

/**
 * Print-only rendering of the export document, portaled to `<body>` so it sits
 * as a direct child the print stylesheet can reveal while hiding the app shell
 * (`html.librechat-exporting body > *:not(.librechat-export-print)`).
 *
 * The style block is inlined and uses fixed black-on-white on purpose: paper is
 * a fixed light medium, and the semantic theme tokens (which follow the app's
 * light/dark surface) would print a dark surface or inverted text illegibly.
 * This is the documented exception to the semantic-token rule — it is a print
 * surface, not an app surface.
 */
const PRINT_STYLES = `
@media screen {
  .librechat-export-print { display: none !important; }
}
@media print {
  html.librechat-exporting body > *:not(.librechat-export-print) { display: none !important; }
  html.librechat-exporting body > .librechat-export-print {
    position: static !important;
    display: block !important;
    width: auto !important;
    margin: 0 !important;
    padding: 0 !important;
    background: #fff !important;
    color: #000 !important;
    font-family: var(--brand-font, Georgia, 'Times New Roman', serif);
    font-size: 11pt;
    line-height: 1.45;
  }
  .librechat-export-print .librechat-export-brand-header {
    display: flex;
    align-items: center;
    gap: 6pt;
    margin: 0 0 10pt;
    padding-bottom: 4pt;
    border-bottom: 0.5pt solid var(--brand-accent, #999);
    font-size: 9pt;
    color: #444;
  }
  .librechat-export-print .librechat-export-logo { max-height: 18pt; width: auto; }
  .librechat-export-print .librechat-export-brand-name { font-weight: 700; letter-spacing: 0.02em; }
  .librechat-export-print .librechat-export-footer {
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    padding-top: 3pt;
    border-top: 0.5pt solid #999;
    font-size: 8pt;
    color: #555;
  }
  .librechat-export-print .librechat-export-title { font-size: 18pt; margin: 0 0 2pt; color: var(--brand-primary, #000); }
  /* Brief: tighter, smaller heading, no accent rules - one page where possible. */
  .librechat-export-print[data-template='brief'] .librechat-export-title { font-size: 15pt; }
  .librechat-export-print[data-template='brief'] .librechat-export-message { margin: 0 0 9pt; }
  .librechat-export-print[data-template='brief'] .librechat-export-sources { border-top: none; padding-top: 0; }
  /* Study: looser body and an accent edge per message, easier to annotate. */
  .librechat-export-print[data-template='study'] .librechat-export-body { line-height: 1.7; }
  .librechat-export-print[data-template='study'] .librechat-export-message {
    border-left: 2pt solid var(--brand-accent, #999);
    padding-left: 8pt;
  }
  .librechat-export-print .librechat-export-meta { font-size: 9pt; color: #444; margin: 0 0 12pt; }
  .librechat-export-print .librechat-export-message { margin: 0 0 14pt; break-inside: avoid; }
  .librechat-export-print .librechat-export-message-header { font-weight: 700; margin: 0 0 2pt; }
  .librechat-export-print .librechat-export-timestamp {
    font-weight: 400;
    font-size: 9pt;
    color: #555;
    margin-left: 6pt;
  }
  .librechat-export-print .librechat-export-body { white-space: pre-wrap; overflow-wrap: anywhere; }
  .librechat-export-print .librechat-export-images { display: flex; flex-wrap: wrap; gap: 6pt; margin-top: 4pt; }
  .librechat-export-print .librechat-export-images img {
    max-width: 45%;
    max-height: 70mm;
    object-fit: contain;
    border: 0.5pt solid #ccc;
    break-inside: avoid;
  }
  .librechat-export-print .librechat-export-note {
    font-size: 9pt;
    font-style: italic;
    color: #555;
    margin: 2pt 0 0;
  }
  .librechat-export-print .librechat-export-sources {
    margin-top: 6pt;
    padding-top: 4pt;
    border-top: 0.5pt solid #999;
    font-size: 9pt;
  }
  .librechat-export-print .librechat-export-sources-title { font-size: 10pt; margin: 0 0 2pt; }
  .librechat-export-print .librechat-export-sources-list { margin: 0; padding-left: 16pt; }
  .librechat-export-print .librechat-export-sources-list li { margin: 0 0 2pt; }
  .librechat-export-print a { color: #000; text-decoration: underline; overflow-wrap: anywhere; }
  .librechat-export-print .librechat-export-snippet { color: #444; }
  @page { margin: 16mm 16mm 20mm; }
}
`;

export default function PrintDocument({ document }: { document: ExportDocument }) {
  const localize = useLocalize();
  const [brand, setBrand] = useState<BrandKit | null>(null);

  /** The kit is read here rather than threaded through the builder: the print
   *  portal is the only consumer, and a failed read must still print. */
  useEffect(() => {
    if (typeof fetch === 'undefined') {
      return;
    }
    let cancelled = false;
    fetch('/api/brand-kit', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((kit: BrandKit | null) => {
        if (!cancelled && kit != null) {
          setBrand(kit);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (typeof window === 'undefined') {
    return null;
  }

  const brandStyle = {
    '--brand-primary': brand?.colors.primary,
    '--brand-accent': brand?.colors.accent,
    '--brand-font': brand != null ? `'${brand.font}', ${SCRIPT_FALLBACKS}` : undefined,
  } as React.CSSProperties;

  const includeCitations = document.includeCitations !== false;
  const includeBranding = document.includeBranding !== false;

  return createPortal(
    <div
      className="librechat-export-print"
      data-testid="export-print-document"
      data-template={document.template}
      style={brandStyle}
    >
      <style>{PRINT_STYLES}</style>
      {includeBranding && (
        <header className="librechat-export-brand-header" data-testid="export-print-branding">
          {brand?.logoUrl != null && brand.logoUrl !== '' && (
            <img className="librechat-export-logo" src={brand.logoUrl} alt="" />
          )}
          <span className="librechat-export-brand-name">{DEFAULT_APP_TITLE}</span>
        </header>
      )}
      <h1 className="librechat-export-title">{document.title}</h1>
      <p className="librechat-export-meta">
        {localize('com_ui_export_pdf_exported_at', { date: document.exportedAt })}
      </p>
      {document.messages.map((message, index) => (
        <article
          key={message.id || `message-${index}`}
          className="librechat-export-message"
          data-testid="export-print-message"
        >
          <div className="librechat-export-message-header">
            <span className="librechat-export-sender">{message.sender}</span>
            {message.createdAt && (
              <span className="librechat-export-timestamp">{message.createdAt}</span>
            )}
          </div>
          <div className="librechat-export-body" dir="auto">
            {message.text}
          </div>
          {message.images.length > 0 && (
            <div className="librechat-export-images">
              {message.images.map((image) => (
                <img key={image.url} src={image.url} alt={image.alt} />
              ))}
            </div>
          )}
          {message.error && (
            <p className="librechat-export-note">{localize('com_ui_export_pdf_error_message')}</p>
          )}
          {includeCitations && message.citations.length > 0 && (
            <section
              className="librechat-export-sources"
              aria-label={localize('com_ui_export_pdf_sources')}
            >
              <h2 className="librechat-export-sources-title">
                {localize('com_ui_export_pdf_sources')}
              </h2>
              <ol className="librechat-export-sources-list" data-testid="export-print-sources">
                {message.citations.map((citation) => (
                  <li key={citation.index} value={citation.index}>
                    {citation.link ? (
                      <a href={citation.link} rel="noreferrer" target="_blank">
                        {citation.title || citation.link}
                      </a>
                    ) : (
                      <span>{citation.title || citation.attribution}</span>
                    )}
                    {citation.snippet && (
                      <span className="librechat-export-snippet"> — {citation.snippet}</span>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </article>
      ))}
      {includeBranding && (
        <footer className="librechat-export-footer" data-testid="export-print-footer">
          {localize('com_ui_export_pdf_exported_at', { date: document.exportedAt })}
        </footer>
      )}
    </div>,
    window.document.body,
  );
}
