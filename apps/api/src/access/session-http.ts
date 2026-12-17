import {
  AccessError,
  readSessionConfiguration,
  sessionCookieName,
  sessionLifetimeSeconds,
  sessionSecret,
  validCsrf,
} from '@fanfy/backend/accounts';
import type { Request, Response } from 'express';

export function protectLocalRequest(request: Request) {
  // Не доверяем Host/Forwarded из DNS rebinding и не включаем trust proxy.
  const expected =
    process.env.FNF_SERVER_MODE === 'stage'
      ? new URL(readSessionConfiguration().apiOrigin).host
      : `127.0.0.1:${request.socket.localPort}`;
  if (request.headers.host !== expected) {
    throw new AccessError('CSRF_REJECTED', 403);
  }
}

export function protectOrigin(request: Request) {
  protectLocalRequest(request);
  const { webOrigin, apiOrigin } = readSessionConfiguration();
  const origin = request.get('origin');
  if (
    origin !== webOrigin &&
    (process.env.FNF_SERVER_MODE === 'stage' || origin !== apiOrigin)
  ) {
    throw new AccessError('CSRF_REJECTED', 403);
  }
  if (request.get('sec-fetch-site') === 'cross-site') {
    throw new AccessError('CSRF_REJECTED', 403);
  }
}

export function requireSessionSecret(request: Request) {
  const secret = sessionSecret(request.headers.cookie);
  if (!secret) throw new AccessError('AUTHENTICATION_REQUIRED', 401);
  return secret;
}

export function protectCsrf(request: Request, secret: string) {
  protectOrigin(request);
  if (!validCsrf(secret, request.get('x-csrf-token'))) {
    throw new AccessError('CSRF_REJECTED', 403);
  }
}

const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
  get secure() {
    return process.env.FNF_SERVER_MODE === 'stage';
  },
};
export function setSessionCookie(response: Response, secret: string) {
  response.cookie(sessionCookieName, secret, {
    ...cookieOptions,
    maxAge: sessionLifetimeSeconds * 1000,
  });
}
export function clearSessionCookie(response: Response) {
  response.clearCookie(sessionCookieName, cookieOptions);
}
