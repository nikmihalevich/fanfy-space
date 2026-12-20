import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function master() {
  const secret = process.env.FNF_AI_MASTER_KEY ?? '';
  const key = Buffer.from(secret, 'base64');
  return key.length === 32 && key.toString('base64') === secret ? key : null;
}
export const configured = () => !!master();
export function aiKeyState() {
  return configured()
    ? 'configured'
    : process.env.FNF_AI_MASTER_KEY
      ? 'invalid'
      : 'missing';
}
export function aiStartup() {
  return {
    configured: 'формат секрета проверен, совместимость — в мониторинге',
    invalid: 'ошибка формата секрета',
    missing: 'секрет отсутствует',
  }[aiKeyState()];
}
export function workerProof() {
  return configured() ? seal('worker-signal', 'ready') : aiKeyState();
}
export function seal(provider: string, value: string) {
  const key = master();
  if (!key) throw new Error('Секрет сервера не настроен');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(provider));
  const data = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}
export function unlock(provider: string, value: string | null) {
  const key = master();
  if (!key || !value) return null;
  try {
    const raw = Buffer.from(value, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    cipher.setAAD(Buffer.from(provider));
    cipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([
      cipher.update(raw.subarray(28)),
      cipher.final(),
    ]).toString();
  } catch {
    return null;
  }
}
