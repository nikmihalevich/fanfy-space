import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { AuthoringRequestError } from '@/shared/api';
import { applyCode, fetchStore } from '../api/store';
import { saveChoice } from './preferences';
import { useStore } from './use-store';

vi.mock('../api/store', () => ({ fetchStore: vi.fn(), applyCode: vi.fn() }));
test('возврат сохраняет валюту вкладки, после 429 код остаётся только в поле до успешной проверки', async () => {
  const data = {
    csrf: 'token',
    store: {
      currency: 'USD',
      currencies: ['USD'],
      precision: 2,
      free: null,
      revision: 1,
      packages: [],
      account: { id: 'user', balance: 0, privateStories: false },
    },
  };
  saveChoice({
    account: null,
    selected: '',
    currency: 'USD',
    input: 'MORE',
    code: 'MORE',
    total: '',
    bonus: 0,
  });
  vi.mocked(fetchStore).mockResolvedValue(data);
  vi.mocked(applyCode)
    .mockRejectedValueOnce(new AuthoringRequestError(429, 'LIMIT'))
    .mockResolvedValueOnce(data);
  const { result } = renderHook(() => useStore());
  await waitFor(() => expect(result.current.error).toBe('limit'));
  expect(fetchStore).toHaveBeenCalledWith('USD', expect.any(AbortSignal));
  expect(result.current.input).toBe('MORE');
  expect(result.current.code).toBe('');
  act(() => result.current.apply('MORE'));
  await waitFor(() => expect(result.current.code).toBe('MORE'));
  act(() => result.current.edit('OTHER'));
  expect(result.current.input).toBe('OTHER');
  expect(result.current.code).toBe('MORE');
  vi.mocked(fetchStore).mockRejectedValueOnce(new TypeError('offline'));
  act(() => result.current.apply('OTHER'));
  await waitFor(() => expect(result.current.failedForm).toBe(false));
  expect(result.current.data).toEqual({ ...data, original: data.store });
  expect(result.current.code).toBe('MORE');
  expect(result.current.input).toBe('OTHER');
  vi.mocked(applyCode).mockResolvedValueOnce(data);
  act(() => result.current.apply('OTHER'));
  await waitFor(() => expect(result.current.code).toBe('OTHER'));
  expect(result.current.failedForm).toBeUndefined();
});
