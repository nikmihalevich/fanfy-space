import { afterEach, expect, it, vi } from 'vitest';
import {
  readLocalJson,
  tryRemoveMatchingJson,
  writeLocalJson,
} from './local-storage';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it('отличает отсутствие записи от недоступного хранилища', () => {
  const parse = vi.fn();
  expect(readLocalJson('key', parse)).toBeNull();
  const denied = new DOMException('Denied', 'SecurityError');
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw denied;
  });
  expect(() => readLocalJson('key', parse)).toThrow(denied);
  expect(() => writeLocalJson('key', {})).toThrow(denied);
  expect(() => tryRemoveMatchingJson('key', {})).not.toThrow();
  expect(parse).not.toHaveBeenCalled();
});

it('оставляет повреждённую запись для восстановления сценарием', () => {
  localStorage.setItem('key', '{');
  expect(() => readLocalJson('key', vi.fn())).toThrow(SyntaxError);
  tryRemoveMatchingJson('key', {});
  expect(localStorage.getItem('key')).toBe('{');
});
