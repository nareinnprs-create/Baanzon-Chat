export type DeveloperApiError = { message: string; status?: number };

export async function developerRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const response = await fetch(path, {
    credentials: 'include',
    ...options,
    headers: {
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers ?? {}),
    },
  });
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const body = data as { error?: string | { message?: string }; message?: string } | null;
    const message =
      (typeof body?.error === 'string' ? body.error : body?.error?.message) ??
      body?.message ??
      `Request failed (${response.status})`;
    throw Object.assign(new Error(message), { status: response.status });
  }
  return data as T;
}
