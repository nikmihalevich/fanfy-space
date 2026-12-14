export class AuthoringRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export async function authoringRequest<T>(
  action: string,
  schema: { parse: (value: unknown) => T },
  options: {
    method?: string;
    body?: unknown;
    csrf?: string;
    key?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const response = await fetch(`/api/authoring/${action}`, {
    method: options.method ?? 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000),
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.csrf ? { 'X-CSRF-Token': options.csrf } : {}),
      ...(options.key ? { 'Idempotency-Key': options.key } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let body: unknown = null;
  if (response.status !== 204) {
    try {
      body = await response.json();
    } catch {
      if (!response.ok)
        throw new AuthoringRequestError(response.status, 'SERVICE_UNAVAILABLE');
      throw new Error('Некорректный ответ API.');
    }
  }
  if (!response.ok) {
    const code =
      body &&
      typeof body === 'object' &&
      'error' in body &&
      body.error &&
      typeof body.error === 'object' &&
      'code' in body.error &&
      typeof body.error.code === 'string'
        ? body.error.code
        : 'SERVICE_UNAVAILABLE';
    throw new AuthoringRequestError(response.status, code);
  }
  return schema.parse(body);
}
