import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { StoreResult } from '@fanfy/api-contracts/admin';
import { AuthoringRequestError } from '@/shared/api';
import { LocaleProvider } from '@/shared/lib/i18n';
import { payment } from '@/features/buy-chapters';
import { applyCode, fetchStore } from '../api/store';
import { useStore } from './use-store';
import { useCheckout } from './use-checkout';

vi.mock('../api/store', () => ({ fetchStore: vi.fn(), applyCode: vi.fn() }));
vi.mock('@/features/buy-chapters', () => ({ payment: vi.fn() }));
const store: StoreResult = {
  account: { id: crypto.randomUUID(), balance: 7, privateStories: false },
  simulation: true,
  revision: 1,
  currency: 'RUB',
  currencies: ['RUB'],
  precision: 2,
  free: null,
  packages: ['Пролог', 'Сага'].map((ru) => ({
    id: crypto.randomUUID(),
    titles: { ru },
    price: '9900',
    total: '9900',
    discount: '0',
    bonus: 0,
    offers: [],
    chapters: 5,
    codeStatus: 'unavailable',
    recommended: false,
    image: null,
  })),
};
async function setup() {
  sessionStorage.clear();
  vi.mocked(fetchStore).mockResolvedValue({ store, csrf: 'token' });
  const { result } = renderHook(
    () => {
      const model = useStore();
      return { model, flow: useCheckout(model) };
    },
    {
      wrapper: ({ children }) => (
        <LocaleProvider initialLocale="ru">{children}</LocaleProvider>
      ),
    },
  );
  await waitFor(() => expect(result.current.model.data).toBeDefined());
  await waitFor(() => expect(result.current.flow.busy).toBe(false));
  return result;
}
test.each([
  ['paid', false, false],
  ['paid', true, false],
  ['paid', false, true],
  ['declined', false, true],
  ['cancelled', false, true],
] as const)(
  'после %s (сверка: %s, код доступен: %s) сохраняем черновик и только действующий код',
  async (status, check, reusable) => {
    const result = await setup();
    const quote = {
      csrf: 'token',
      store: {
        ...store,
        packages: store.packages.map((p) => ({
          ...p,
          codeStatus: 'applied' as const,
        })),
      },
    };
    vi.mocked(applyCode)
      .mockResolvedValueOnce(quote)
      .mockResolvedValue(reusable ? quote : { csrf: 'token', store });
    const code = check ? 'fan25' : 'FAN25';
    act(() => result.current.model.apply(code));
    await waitFor(() => expect(result.current.model.code).toBe(code));
    if (!check) act(() => result.current.model.edit('OTHER'));
    act(() => result.current.flow.choose(store.packages[0].id));
    const draft = result.current.flow.draft!;
    const api = vi.mocked(payment).mockReset();
    if (check) api.mockRejectedValueOnce(new Error('lost'));
    api.mockResolvedValueOnce({
      ...draft,
      id: crypto.randomUUID(),
      title: 'Пролог',
      createdAt: new Date().toISOString(),
      settledAt: null,
      total: draft.price,
      status,
    });
    await act(() => result.current.flow.pay(status));
    if (check) await act(() => result.current.flow.check());
    await waitFor(() => expect(result.current.model.busy).toBe(false));
    act(() => result.current.flow.close());
    expect(result.current.model.code).toBe(reusable ? 'FAN25' : '');
    expect(result.current.model.input).toBe(check ? '' : 'OTHER');
    expect(result.current.model.rejected).toBeUndefined();
  },
);
test('после конфликта обновляем только расчёт и ждём подтверждения', async () => {
  const api = vi
    .mocked(payment)
    .mockReset()
    .mockRejectedValueOnce(new AuthoringRequestError(409, 'STALE'));
  const result = await setup();
  act(() => result.current.flow.choose(store.packages[0].id));
  vi.mocked(fetchStore).mockResolvedValue({
    csrf: 'token',
    store: {
      ...store,
      revision: 2,
      packages: store.packages.map((p) => ({
        ...p,
        price: '12000',
        total: '12000',
      })),
    },
  });
  const draft = result.current.flow.draft!;
  await act(() => result.current.flow.pay('paid'));
  expect(api.mock.calls.map(([, input]) => input.action)).toEqual(['create']);
  await waitFor(() => expect(result.current.flow.draft?.price).toBe('12000'));
  expect(result.current.flow.draft?.requestKey).not.toBe(draft.requestKey);
  expect(result.current.flow.open).toBe(true);
});

test('сверка ограничена текущим окном и ключом попытки, закрытие всё сбрасывает', async () => {
  const api = vi
    .mocked(payment)
    .mockReset()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(null);
  const result = await setup();
  expect(api).not.toHaveBeenCalled();
  act(() => result.current.flow.choose(store.packages[0].id));
  const original = result.current.flow.draft!;
  await act(() => result.current.flow.pay('paid'));
  expect(result.current.flow.uncertain).toBe(true);
  await act(() => result.current.flow.pay('paid'));
  expect(api).toHaveBeenCalledTimes(1);
  await act(() => result.current.flow.check());
  expect(result.current.flow.issue).toBe('missing');
  await act(() => result.current.flow.pay('paid'));
  expect(api).toHaveBeenCalledTimes(2);
  expect(api.mock.calls[1][1]).toEqual({
    action: 'status',
    requestKey: original.requestKey,
  });
  act(() => result.current.flow.close());
  expect(result.current.flow.open).toBe(false);
  expect(result.current.flow.draft).toBeUndefined();
  await waitFor(() => expect(result.current.model.busy).toBe(false));
  act(() => result.current.flow.choose(store.packages[1].id));
  expect(result.current.flow.draft?.packageId).toBe(store.packages[1].id);
  expect(result.current.flow.draft?.requestKey).not.toBe(original.requestKey);
  expect(api).toHaveBeenCalledTimes(2);
});

test('ошибка сверки и ожидание сохраняют ключ до позднего подтверждения', async () => {
  const result = await setup();
  act(() => result.current.flow.choose(store.packages[0].id));
  const draft = result.current.flow.draft!;
  const receipt = {
    ...draft,
    id: crypto.randomUUID(),
    title: 'Пролог',
    test: true,
    createdAt: new Date().toISOString(),
    settledAt: null,
    total: draft.price,
    offers: [],
    status: 'pending' as const,
  };
  const api = vi
    .mocked(payment)
    .mockReset()
    .mockRejectedValueOnce(new Error('lost'))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(receipt)
    .mockResolvedValueOnce({ ...receipt, status: 'paid' });
  await act(() => result.current.flow.pay('paid'));
  for (const issue of ['statusFailed', 'processing', undefined]) {
    await act(() => result.current.flow.check());
    expect(result.current.flow.issue).toBe(issue);
  }
  expect(result.current.flow.order?.status).toBe('paid');
  expect(api.mock.calls.slice(1).map(([, input]) => input)).toEqual(
    Array(3).fill({ action: 'status', requestKey: draft.requestKey }),
  );
});
