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
  if (request.headers.host !== `127.0.0.1:${request.socket.localPort}`) {
    throw new AccessError('CSRF_REJECTED', 403);
  }
}

export function protectOrigin(request: Request) {
  protectLocalRequest(request);
  const { webOrigin, apiOrigin } = readSessionConfiguration();
  if (![webOrigin, apiOrigin].includes(request.get('origin') ?? '')) {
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
  secure: false,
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
