import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { apiBaseUrl, request } from 'librechat-data-provider';
import { Alert, Input, Label, Textarea } from '@librechat/client';

export type Rec = Record<string, unknown>;

const base = () => `${apiBaseUrl()}/api/india`;

export const india = {
  get: <T = unknown,>(path: string) => request.get(`${base()}${path}`) as Promise<T>,
  post: <T = unknown,>(path: string, body?: unknown) =>
    request.post(`${base()}${path}`, body ?? {}) as Promise<T>,
  patch: <T = unknown,>(path: string, body?: unknown) =>
    request.patch(`${base()}${path}`, body ?? {}) as Promise<T>,
  del: <T = unknown,>(path: string) => request.delete(`${base()}${path}`) as Promise<T>,
};

export function withQuery(
  path: string,
  params: Record<string, string | number | boolean | undefined>,
) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      query.set(key, String(value));
    }
  }
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export function errMsg(error: unknown): string {
  if (error && typeof error === 'object') {
    const rec = error as Rec;
    const response = asRec(rec.response);
    const data = asRec(response.data);
    const message = rec.message ?? data.error ?? data.message;
    if (typeof message === 'string' && message.trim()) {
      return message;
    }
  }
  return 'Request failed. Please try again.';
}

export function asRec(value: unknown): Rec {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : {};
}

export function str(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

export function num(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Flattens a stored IndiaRecord wrapper (`{ id, kind, data }`) into one object. */
export function unwrapRec(item: unknown): Rec {
  const rec = asRec(item);
  const inner = asRec(rec.data);
  if (
    Object.keys(inner).length > 0 &&
    Object.keys(rec).some((key) => key === 'kind' || key === 'data')
  ) {
    const merged: Rec = { ...inner, ...rec };
    if (merged.id == null && inner.id != null) merged.id = inner.id;
    delete merged.data;
    delete merged.kind;
    delete merged.user;
    return merged;
  }
  return rec;
}

export function listOf<T = Rec>(res: unknown, ...keys: string[]): T[] {
  const rec = asRec(res);
  const candidates: unknown[] = Array.isArray(res)
    ? [res]
    : [...keys.map((key) => rec[key]), rec.items, rec.records, rec.data, rec.results];
  const arr = candidates.find(Array.isArray) as unknown[] | undefined;
  return (arr ?? []).map((item) => unwrapRec(item)) as T[];
}

export function unwrapResult(res: unknown): Rec {
  const rec = unwrapRec(res);
  for (const key of ['result', 'data', 'summary']) {
    if (rec[key] && typeof rec[key] === 'object' && !Array.isArray(rec[key])) {
      const inner = asRec(rec[key]);
      if (Object.keys(inner).length > 0) {
        return { ...rec, ...inner };
      }
    }
  }
  return rec;
}

export function useAsync<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    loaderRef.current().then(
      (value) => {
        if (!alive) return;
        setData(value);
        setLoading(false);
      },
      (err) => {
        if (!alive) return;
        setError(errMsg(err));
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, setData, loading, error, reload };
}

export function Field({
  label,
  id,
  children,
  hint,
}: {
  label: string;
  id?: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} variant="section">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-xs text-text-secondary">{hint}</p> : null}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  id,
  placeholder,
  type = 'text',
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  type?: string;
  required?: boolean;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <Field label={label} id={inputId}>
      <Input
        id={inputId}
        type={type}
        value={value}
        placeholder={placeholder}
        required={required}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  id,
  rows = 4,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  rows?: number;
  placeholder?: string;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <Field label={label} id={inputId}>
      <Textarea
        id={inputId}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  id,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  id?: string;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <Field label={label} id={inputId}>
      <select
        id={inputId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full rounded-lg border border-border-light bg-surface-secondary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function CheckboxField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4 rounded border-border-light accent-surface-inverted"
      />
      <Label htmlFor={id}>{label}</Label>
    </div>
  );
}

export function Card({
  title,
  actions,
  children,
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border-light bg-surface-primary p-4">
      {title || actions ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title ? <h2 className="text-sm font-semibold text-text-primary">{title}</h2> : null}
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function ErrorAlert({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <Alert variant="error" role="alert">
      <span className="text-sm">{message}</span>
    </Alert>
  );
}

export function Notice({
  children,
  variant = 'info',
}: {
  children: ReactNode;
  variant?: 'info' | 'warning' | 'success' | 'neutral';
}) {
  return (
    <Alert variant={variant}>
      <div className="text-sm">{children}</div>
    </Alert>
  );
}

export function humanize(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const HIDDEN_KEYS = new Set(['kind', 'user', '__v', '_id', 'data', 'generatedBy']);

function isPrimitive(value: unknown): boolean {
  return value == null || ['string', 'number', 'boolean'].includes(typeof value);
}

/** Read-only renderer for arbitrary JSON results returned by the India packs. */
export function DataView({ data }: { data: unknown }) {
  if (data == null || data === '') return null;
  if (typeof data === 'string') {
    return <p className="whitespace-pre-wrap break-words text-sm text-text-primary">{data}</p>;
  }
  if (typeof data === 'number' || typeof data === 'boolean') {
    return <span className="text-sm text-text-primary">{String(data)}</span>;
  }
  if (Array.isArray(data)) {
    if (data.length === 0) {
      return <p className="text-sm text-text-secondary">None.</p>;
    }
    if (data.every(isPrimitive)) {
      return (
        <ul className="list-disc space-y-1 pl-5 text-sm text-text-primary">
          {data.map((entry, index) => (
            <li key={index}>{String(entry)}</li>
          ))}
        </ul>
      );
    }
    return (
      <div className="space-y-2">
        {data.map((entry, index) => (
          <div
            key={index}
            className="rounded-lg border border-border-light bg-surface-secondary p-3"
          >
            <DataView data={entry} />
          </div>
        ))}
      </div>
    );
  }
  if (typeof data === 'object') {
    const entries = Object.entries(asRec(data)).filter(
      ([key, value]) =>
        !HIDDEN_KEYS.has(key) && value !== undefined && value !== null && value !== '',
    );
    if (entries.length === 0) {
      return <p className="text-sm text-text-secondary">No details.</p>;
    }
    return (
      <dl className="grid gap-3 sm:grid-cols-2">
        {entries.map(([key, value]) => (
          <div key={key} className={isPrimitive(value) ? 'min-w-0' : 'min-w-0 sm:col-span-2'}>
            <dt className="text-xs font-medium uppercase tracking-wide text-text-secondary">
              {humanize(key)}
            </dt>
            <dd className="mt-1 min-w-0 text-sm text-text-primary">
              <DataView data={value} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return null;
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg border border-border-light bg-surface-secondary p-3">
      <div className="text-xs font-medium uppercase tracking-wide text-text-secondary">{label}</div>
      <div className="mt-1 text-lg font-semibold text-text-primary">{value}</div>
    </div>
  );
}

export function formatInr(value: unknown): string {
  const amount = num(value, 0);
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `₹${amount.toFixed(2)}`;
  }
}

export function downloadText(filename: string, text: string, mime = 'text/plain') {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return;
  }
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
