// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest';
import { story } from '../../../../tests/fixtures/stories';
import { publicId } from '../../../../tests/fixtures/public-reading';
import { ApiError } from '@/shared/api';

vi.mock('server-only', () => ({}));
vi.mock('@/shared/lib/i18n/index.server', () => ({
  requestLocale: async () => 'es',
}));
vi.mock('next/headers', () => ({ headers: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('@/shared/api/index.server', () => ({
  readPublicStory: vi.fn(),
  canReadStory: vi.fn(),
}));
import { headers } from 'next/headers';
import { canReadStory, readPublicStory } from '@/shared/api/index.server';
import { readerRequest } from './reader-request';

beforeEach(() => {
  vi.mocked(headers).mockResolvedValue(
    new Headers() as Awaited<ReturnType<typeof headers>>,
  );
});

test('публичный результат не зависит от cookie владельца', async () => {
  vi.mocked(readPublicStory).mockResolvedValue(story);
  expect(await readerRequest(publicId(1))).toEqual(story);
  expect(readPublicStory).toHaveBeenCalledWith(publicId(1), 'es');
  expect(headers).not.toHaveBeenCalled();
  expect(canReadStory).not.toHaveBeenCalled();
});

test('анонимная приватная или отсутствующая история возвращает 404', async () => {
  vi.mocked(readPublicStory).mockRejectedValue(new ApiError(404));
  await expect(readerRequest(publicId(4))).rejects.toThrow('NOT_FOUND');
});

test('владельцу возвращается только оболочка без приватных данных', async () => {
  vi.mocked(readPublicStory).mockRejectedValue(new ApiError(404));
  vi.mocked(headers).mockResolvedValue(
    new Headers({
      cookie: 'fnf_session=synthetic-owner',
    }) as Awaited<ReturnType<typeof headers>>,
  );
  vi.mocked(canReadStory).mockResolvedValue(undefined);
  expect(await readerRequest(publicId(4))).toBeUndefined();
  expect(canReadStory).toHaveBeenCalledWith(publicId(4), 'synthetic-owner');
});

test('неизвестная история остаётся 404 и при наличии сессии', async () => {
  vi.mocked(readPublicStory).mockRejectedValue(new ApiError(404));
  vi.mocked(headers).mockResolvedValue(
    new Headers({
      cookie: 'fnf_session=synthetic-owner',
    }) as Awaited<ReturnType<typeof headers>>,
  );
  vi.mocked(canReadStory).mockRejectedValue(new ApiError(404));
  await expect(readerRequest(publicId(999))).rejects.toThrow('NOT_FOUND');
});

test('сбой API не маскируется под отсутствие книги', async () => {
  vi.mocked(readPublicStory).mockRejectedValue(new ApiError(503));
  expect(await readerRequest(publicId(1))).toBeUndefined();
});

test('неоднозначная сессия не открывает приватный серверный ответ', async () => {
  vi.mocked(readPublicStory).mockRejectedValue(new ApiError(404));
  vi.mocked(headers).mockResolvedValue(
    new Headers({
      cookie: 'fnf_session=first; fnf_session=second',
    }) as Awaited<ReturnType<typeof headers>>,
  );
  await expect(readerRequest(publicId(4))).rejects.toThrow('NOT_FOUND');
  expect(canReadStory).not.toHaveBeenCalled();
});
