import {
  expiryAttributeScript,
  readLocalText,
  removeLocalText,
  writeLocalText,
} from '../local-storage';

const key = 'fanfy:session-hint:v1';
export const sessionHintScript = expiryAttributeScript(
  key,
  'data-session-hint',
);
let fallback: number | undefined;

// Только подсказка для навигации. Права и данные аккаунта всегда запрашиваются отдельно.
export function rememberSessionExpiry(expiresAt: string | null) {
  const time = expiresAt ? Date.parse(expiresAt) : 0;
  try {
    if (time > Date.now()) writeLocalText(key, String(time));
    else removeLocalText(key);
    fallback = undefined;
  } catch {
    // При запрете хранения подсказка действует только в текущем документе.
    fallback = time;
  }
  window.dispatchEvent(new Event(key));
}

function expiry() {
  if (fallback !== undefined) return fallback;
  try {
    const time = Number(readLocalText(key));
    return Number.isSafeInteger(time) ? time : 0;
  } catch {
    return 0;
  }
}

export function hasSessionHint() {
  return expiry() > Date.now();
}

export function subscribeSessionHint(notify: () => void) {
  let timer: number | undefined;
  function update() {
    window.clearTimeout(timer);
    const remaining = expiry() - Date.now();
    if (remaining > 0)
      timer = window.setTimeout(update, Math.min(remaining, 2147483647));
    notify();
  }
  function storage(event: StorageEvent) {
    if (event.key === key || event.key === null) {
      fallback = undefined;
      update();
    }
  }
  update();
  window.addEventListener(key, update);
  window.addEventListener('storage', storage);
  window.addEventListener('pageshow', update);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener(key, update);
    window.removeEventListener('storage', storage);
    window.removeEventListener('pageshow', update);
  };
}
