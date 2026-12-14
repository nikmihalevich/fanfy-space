export class CreationRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export async function creationRequest<T>(
  action: string,
  schema: { parse: (value: unknown) => T },
  options: {
    method?: string;
    body?: unknown;
    csrf?: string;
    key?: string;
  } = {},
) {
  const response = await fetch(`/api/dev/first-chapter/${action}`, {
    method: options.method ?? 'GET',
    cache: 'no-store',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.csrf ? { 'X-CSRF-Token': options.csrf } : {}),
      ...(options.key ? { 'Idempotency-Key': options.key } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body: unknown = await response.json();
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
    throw new CreationRequestError(response.status, code);
  }
  return schema.parse(body);
}
