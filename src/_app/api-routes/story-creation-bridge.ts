import {
  apiOrigin,
  failure,
  responseHeaders,
  sessionCookie,
} from './story-read-bridge';
import type { BridgeContext, BridgeOptions } from './story-read-bridge';

const maxBody = 1024 * 1024;
const metadataFields = [
  'title',
  'language',
  'fandom',
  'world',
  'characters',
  'tags',
  'favorite',
];
const fields = [
  ...metadataFields,
  'creationMode',
  'requestId',
  'expectedAccountId',
];

async function readBody(request: Request, signal: AbortSignal) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Empty body');
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    signal.throwIfAborted();
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maxBody) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    ) as unknown;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

type WriteBridgeOptions = BridgeOptions & {
  getWebOrigin?: () => string | undefined;
};

export function createStoryCreationBridge(options: WriteBridgeOptions) {
  return createStoryWriteBridge(options, 'POST');
}

export function createStoryEditingBridge(options: WriteBridgeOptions) {
  return createStoryWriteBridge(options, 'PUT');
}

function createStoryWriteBridge(
  {
    getApiOrigin,
    getWebOrigin = () => 'http://127.0.0.1:3000',
    fetcher = fetch,
    timeoutMs = 12_000,
  }: WriteBridgeOptions,
  method: 'POST' | 'PUT',
) {
  return async function write(request: Request, context: BridgeContext) {
    const { parts } = await context.params;
    const target =
      method === 'POST'
        ? parts.length === 1 && parts[0] === 'stories'
        : parts.length === 2 &&
          parts[0] === 'stories' &&
          /^[1-9]\d{0,17}$/.test(parts[1]);
    if (!target) {
      const readable =
        (parts[0] === 'account' && parts.length === 1) ||
        (parts.length === 3 &&
          parts[0] === 'account' &&
          parts[1] === 'stories' &&
          /^(?:summaries|[1-9]\d{0,17})$/.test(parts[2])) ||
        (parts.length === 1 && parts[0] === 'stories') ||
        (parts[0] === 'stories' &&
          parts.length === 2 &&
          /^(?:summaries|[1-9]\d{0,17})$/.test(parts[1]));
      return failure(readable ? 405 : 404, 'Not allowed');
    }
    if (request.method !== method) return failure(405, 'Method not allowed');
    const url = new URL(request.url);
    if (url.search) return failure(400, 'Query parameters are not supported');
    const revision = request.headers.get('if-match');
    if (method === 'PUT') {
      if (revision === null) return failure(428, 'If-Match required');
      if (!/^[0-9]{1,18}$/.test(revision))
        return failure(400, 'Invalid If-Match');
    }
    // Next.js может нормализовать request.url к внутреннему hostname.
    // Доверенный browser origin задаётся сервером, не Host/X-Forwarded-* клиента.
    const webOrigin = apiOrigin(getWebOrigin());
    if (!webOrigin) return failure(503, 'Web origin unavailable');
    if (
      request.headers.get('origin') !== webOrigin ||
      request.headers.get('sec-fetch-site') === 'cross-site'
    ) {
      return failure(403, 'Origin not allowed');
    }
    if (
      !/^application\/json(?:;\s*charset=utf-8)?$/i.test(
        request.headers.get('content-type') ?? '',
      )
    ) {
      return failure(415, 'JSON required');
    }
    const length = request.headers.get('content-length');
    if (length && (!/^\d+$/.test(length) || Number(length) > maxBody)) {
      return failure(413, 'Request too large');
    }
    const origin = apiOrigin(getApiOrigin());
    if (!origin) return failure(503, 'API unavailable');
    const session = sessionCookie(request.headers);
    if (session === null) return failure(400, 'Ambiguous or invalid session');
    if (!session) return failure(401, 'Account session required');
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(timeoutMs),
    ]);
    let data: unknown;
    try {
      data = await readBody(request, signal);
    } catch {
      return failure(signal.aborted ? 408 : 400, 'Invalid request body');
    }
    if (data === undefined) return failure(413, 'Request too large');
    if (data === null || typeof data !== 'object' || Array.isArray(data))
      return failure(400, 'Invalid metadata write');
    const payload = data as Record<string, unknown>;
    const allowed =
      method === 'POST' ? fields : [...metadataFields, 'expectedAccountId'];
    if (
      Object.keys(payload).length !== allowed.length ||
      !allowed.every((field) => Object.hasOwn(payload, field)) ||
      !Number.isSafeInteger(payload.expectedAccountId) ||
      Number(payload.expectedAccountId) <= 0 ||
      (method === 'POST' &&
        (payload.creationMode !== 'metadata' ||
          typeof payload.requestId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            payload.requestId,
          )))
    ) {
      return failure(400, 'Invalid metadata write');
    }
    const headers = new Headers({ 'X-Fanfy-Session': session });
    const options: RequestInit = {
      cache: 'no-store',
      redirect: 'error',
      signal,
    };
    try {
      const account = await fetcher(`${origin}/fanfy/api/account`, {
        ...options,
        headers,
      });
      if (!account.ok) {
        await account.body?.cancel();
        return failure(
          account.status === 401 ? 401 : 503,
          'Account unavailable',
        );
      }
      const identity: unknown = await account.json();
      if (
        !identity ||
        typeof identity !== 'object' ||
        !('id' in identity) ||
        identity.id !== payload.expectedAccountId
      ) {
        return failure(409, 'Account changed');
      }
      headers.set('Content-Type', 'application/json');
      // Python проверяет свой доверенный origin и повторно проверяет аккаунт.
      // Launcher задаёт этот Origin независимо от опубликованного Docker-порта.
      // QA использует случайный порт транспорта, а не другой доверенный Origin.
      headers.set('Origin', 'http://127.0.0.1:8765');
      if (method === 'PUT' && revision !== null)
        headers.set('If-Match', revision);
      const response = await fetcher(`${origin}/fanfy/api/${parts.join('/')}`, {
        ...options,
        method,
        headers,
        body: JSON.stringify(payload),
      });
      if (
        (response.status >= 300 && response.status < 400) ||
        !/^application\/json(?:;|$)/i.test(
          response.headers.get('content-type') ?? '',
        )
      ) {
        await response.body?.cancel();
        return failure(502, 'Invalid API response');
      }
      return new Response(response.body, {
        status: response.status,
        headers: {
          ...responseHeaders,
          'Content-Type': 'application/json; charset=utf-8',
        },
      });
    } catch {
      // После отправки исход неизвестен: клиент сохраняет identity и payload.
      return failure(502, 'API unavailable');
    }
  };
}
