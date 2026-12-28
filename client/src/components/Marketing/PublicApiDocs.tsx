import { Link } from 'react-router-dom';
import { useDocumentTitle, useLocalize } from '~/hooks';
import { localizeMarketing as copy } from './copy';
import MarketingLayout from './MarketingLayout';

const ENDPOINTS: Array<{ method: string; path: string; description: string }> = [
  { method: 'GET', path: '/api/v1/models', description: 'List available models.' },
  {
    method: 'POST',
    path: '/api/v1/chat/completions',
    description: 'Create an OpenAI-compatible chat completion.',
  },
  { method: 'GET', path: '/api/v1/files', description: 'List uploaded files.' },
  { method: 'POST', path: '/api/v1/files', description: 'Upload a file for chat or tools.' },
  { method: 'DELETE', path: '/api/v1/files/{id}', description: 'Delete a file.' },
  { method: 'GET', path: '/api/v1/webhooks', description: 'List webhook endpoints.' },
  { method: 'POST', path: '/api/v1/webhooks', description: 'Register a webhook endpoint.' },
  { method: 'GET', path: '/api/v1/batches', description: 'List asynchronous batch jobs.' },
  { method: 'POST', path: '/api/v1/batches', description: 'Submit a JSONL batch job.' },
  { method: 'GET', path: '/api/v1/usage', description: 'Read metered usage for the API key.' },
];

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary';

/** Public API documentation overview derived from docs/openapi-baanzon.yaml. */
export default function PublicApiDocs() {
  const t = useLocalize();
  useDocumentTitle(copy(t, 'com_ui_docs_doc_title', 'API documentation - Baanzon Chat'));

  return (
    <MarketingLayout>
      <section className="mx-auto max-w-4xl px-4 py-14 sm:px-5 sm:py-16">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
          {t('com_ui_developer_title')}
        </p>
        <h1 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
          {copy(t, 'com_ui_docs_title', 'API documentation')}
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-text-secondary">
          {copy(
            t,
            'com_ui_docs_description',
            'The Baanzon Chat Public API is OpenAI-compatible and served under /api/v1. Authenticate with a scoped API key created in Developer settings.',
          )}
        </p>

        <div className="mt-8 rounded-2xl border border-border-light bg-surface-secondary p-5 sm:p-6">
          <h2 className="text-base font-medium text-text-primary">
            {copy(t, 'com_ui_docs_auth_title', 'Authentication')}
          </h2>
          <p className="mt-2 text-sm leading-6 text-text-secondary">
            {copy(
              t,
              'com_ui_docs_auth_body',
              'Send your API key as a Bearer token on every request: Authorization: Bearer YOUR_API_KEY.',
            )}
          </p>
          <pre className="mt-4 overflow-x-auto rounded-lg bg-surface-code p-3 font-mono text-xs text-text-primary">
            {`curl https://baanzonchat.opraiz.com/api/v1/models \\\n  -H "Authorization: Bearer $BAANZON_API_KEY"`}
          </pre>
        </div>

        <div className="mt-8">
          <h2 className="text-base font-medium text-text-primary">
            {t('com_ui_developer_endpoints')}
          </h2>
          <ul className="mt-3 divide-y divide-border-light rounded-2xl border border-border-light bg-surface-primary">
            {ENDPOINTS.map((endpoint) => (
              <li
                key={`${endpoint.method} ${endpoint.path}`}
                className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:gap-3"
              >
                <span className="inline-flex w-16 shrink-0 rounded-full bg-surface-secondary px-2 py-0.5 text-center text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                  {endpoint.method}
                </span>
                <code className="shrink-0 font-mono text-xs text-text-primary">
                  {endpoint.path}
                </code>
                <span className="text-sm text-text-secondary">{endpoint.description}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-5 text-text-secondary">
            {copy(
              t,
              'com_ui_docs_spec_note',
              'The full OpenAPI 3.1 schema is published with the source repository in docs/openapi-baanzon.yaml.',
            )}
          </p>
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            to="/developer"
            className={`inline-flex min-h-11 items-center rounded-full bg-accent-primary px-5 py-2.5 text-sm font-medium text-text-inverted transition-colors hover:bg-accent-primary/90 ${focusRing}`}
          >
            {copy(t, 'com_ui_docs_open_developer', 'Open Developer settings')}
          </Link>
          <Link
            to="/help"
            className={`inline-flex min-h-11 items-center rounded-full border border-border-medium px-5 py-2.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-hover ${focusRing}`}
          >
            {t('com_nav_help')}
          </Link>
        </div>
      </section>
    </MarketingLayout>
  );
}
