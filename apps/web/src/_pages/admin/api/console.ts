import {
  consoleResult,
  consoleReceipt,
  revealRequest,
  revealResult,
  type ConsoleChange,
  type StudioCommand,
  type ConsoleResult,
} from '@fanfy/api-contracts/admin';
import { sessionResponseSchema } from '@fanfy/api-contracts/session';
import { authoringRequest, AuthoringRequestError } from '@/shared/api';

async function readAccess(signal: AbortSignal) {
  const session = await authoringRequest('session/', sessionResponseSchema, {
    signal,
  });
  if (!session.account) throw new AuthoringRequestError(401, 'UNAUTHORIZED');
  return { actor: session.account.id, csrf: session.csrfToken };
}
export async function fetchConsole(
  body: unknown,
  signal: AbortSignal,
  access?: { actor: string; csrf: string },
  expectedActor?: string,
) {
  const { actor, csrf } = access ?? (await readAccess(signal));
  if (expectedActor && actor !== expectedActor)
    throw new AuthoringRequestError(403, 'ACCESS_DENIED');
  const started = performance.now();
  const data: ConsoleResult = await authoringRequest(
    'console/',
    consoleResult,
    { method: 'POST', body, csrf, signal },
  );
  if (data.actor !== actor)
    throw new AuthoringRequestError(403, 'ACCESS_DENIED');
  return {
    data,
    csrf,
    apiMs: Math.round(performance.now() - started),
    time: new Date().toLocaleTimeString('ru', { timeStyle: 'long' }),
  };
}
export async function changeConsole(
  body: ConsoleChange | StudioCommand,
  csrf: string,
) {
  const result = await authoringRequest('console-change/', consoleReceipt, {
    method: 'POST',
    body,
    csrf,
  });
  if (result.requestKey !== body.requestKey) throw new Error();
  return result;
}
export const denied = (e: unknown) =>
  e instanceof AuthoringRequestError && [401, 403].includes(e.status);

export async function reveal(
  id: string,
  actor: string,
  csrf: string,
  signal: AbortSignal,
) {
  const result = await authoringRequest('console-reveal/', revealResult, {
    method: 'POST',
    csrf,
    signal,
    body: revealRequest.parse({ id }),
  });
  if (result.id !== id || result.actor !== actor)
    throw new AuthoringRequestError(403, 'ACCESS_DENIED');
  return result.email;
}
