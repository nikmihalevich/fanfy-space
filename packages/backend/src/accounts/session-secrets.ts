import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

export const sessionCookieName = 'fnf_session';
export const sessionLifetimeSeconds = 7 * 24 * 60 * 60;
export const secretPattern = /^[A-Za-z0-9_-]{43}$/;

export const newSecret = () => randomBytes(32).toString('base64url');
export const hashSecret = (secret: string) =>
  createHash('sha256').update(secret).digest('hex');
export const csrfForSession = (secret: string) =>
  createHmac('sha256', secret).update('fanfy:csrf:v1').digest('base64url');

export function validCsrf(secret: string, csrf: string | undefined) {
  if (!csrf || !secretPattern.test(csrf)) return false;
  return timingSafeEqual(
    Buffer.from(csrf),
    Buffer.from(csrfForSession(secret)),
  );
}

export function sessionSecret(cookie: string | undefined) {
  const values = (cookie ?? '')
    .split(';')
    .map((value) => value.trim())
    .filter((value) => value.startsWith(`${sessionCookieName}=`));
  if (values.length !== 1) return null;
  const value = values[0]?.slice(sessionCookieName.length + 1) ?? '';
  return secretPattern.test(value) ? value : null;
}
