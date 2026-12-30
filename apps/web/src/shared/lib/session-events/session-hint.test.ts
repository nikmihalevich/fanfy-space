import { afterEach, expect, test, vi } from 'vitest';
import {
  hasSessionHint,
  rememberSessionExpiry,
  subscribeSessionHint,
} from './session-hint';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rememberSessionExpiry(null);
});

test('подсказка исчезает по сроку сессии даже без ответа сервера', () => {
  vi.useFakeTimers();
  const notify = vi.fn();
  const stop = subscribeSessionHint(notify);
  try {
    rememberSessionExpiry(new Date(Date.now() + 1000).toISOString());
    expect(hasSessionHint()).toBe(true);
    notify.mockClear();
    vi.advanceTimersByTime(1000);
    expect(notify).toHaveBeenCalledOnce();
    expect(hasSessionHint()).toBe(false);
  } finally {
    stop();
  }
});

test('при ошибке записи подтверждённые вход и выход работают в текущем документе', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('QuotaExceededError');
  });
  rememberSessionExpiry(new Date(Date.now() + 60000).toISOString());
  expect(hasSessionHint()).toBe(true);
  rememberSessionExpiry(null);
  expect(hasSessionHint()).toBe(false);
});

test('выход в соседней вкладке сразу обновляет подписчика', () => {
  rememberSessionExpiry(new Date(Date.now() + 60000).toISOString());
  const notify = vi.fn();
  const stop = subscribeSessionHint(notify);
  try {
    notify.mockClear();
    const key = 'fanfy:session-hint:v1';
    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent('storage', { key }));
    expect(notify).toHaveBeenCalledOnce();
    expect(hasSessionHint()).toBe(false);
  } finally {
    stop();
  }
});
