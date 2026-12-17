// @vitest-environment node
import { expect, test, vi } from 'vitest';
import { story, summaries } from '../../../tests/fixtures/stories';
import {
  publicId,
  publicCatalogResponse,
} from '../../../tests/fixtures/public-reading';
import { ApiError } from '@/shared/api';
vi.mock('server-only', () => ({}));
vi.mock('@/shared/api/index.server', () => ({
  readCatalogResponse: vi.fn(),
  readPublicStory: vi.fn(),
}));
import {
  readCatalogResponse,
  readPublicStory,
} from '@/shared/api/index.server';
import { publicReading } from './public-reading.server';

const request = (path: string, method = 'GET') =>
  publicReading(
    new Request(`http://localhost/api/${path}`, {
      method,
      headers: {
        cookie: 'fnf_session=PRIVATE',
        authorization: 'Bearer PRIVATE',
      },
    }),
    {
      params: Promise.resolve({
        parts: path.split('?')[0].split('/').filter(Boolean),
      }),
    },
  );

test('ограниченный мост передаёт фильтры, но не cookie, заголовки или авторские поля', async () => {
  vi.mocked(readCatalogResponse).mockResolvedValue(
    publicCatalogResponse(summaries),
  );
  const response = await request('stories/?tag=море&tag=тайна&search=Маяк');
  expect(response.status).toBe(200);
  expect(readCatalogResponse).toHaveBeenCalledWith({
    search: 'Маяк',
    tags: ['море', 'тайна'],
    fandom: '',
    language: '',
  });
  const body = await response.json();
  for (const key of [
    'world',
    'characters',
    'favorite',
    'revision',
    'accountId',
  ])
    expect(body.items[0]).not.toHaveProperty(key);
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
});
test('чтение книги не сериализует анкету, HEAD не возвращает тело', async () => {
  vi.mocked(readPublicStory).mockResolvedValue({ ...story, id: publicId(1) });
  const response = await request(`stories/${publicId(1)}/`);
  expect(await response.text()).not.toContain('Смотрительница');
  expect(readPublicStory).toHaveBeenCalledWith(publicId(1), undefined);
  const head = await request(`stories/${publicId(1)}/`, 'HEAD');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
});
test.each([
  'stories/?url=http://evil.test',
  'stories/?tag=&tag=ok',
  `stories/${publicId(1)}/?candidate=secret`,
])('параметры %s не становятся произвольным upstream', async (path) => {
  const response = await request(path);
  expect(response.status).toBe(422);
  expect(readCatalogResponse).not.toHaveBeenCalled();
  expect(readPublicStory).not.toHaveBeenCalled();
});
test('ошибка 503 не раскрывает детали и не превращается в пустой каталог; 404 одинаков для отсутствующей и приватной', async () => {
  vi.mocked(readCatalogResponse).mockRejectedValue(new Error('SECRET_SQL'));
  expect(await (await request('stories/')).json()).toEqual({
    error: { code: 'SERVICE_UNAVAILABLE' },
  });
  vi.mocked(readPublicStory).mockRejectedValue(new ApiError(404));
  const response = await request(`stories/${publicId(1)}/`);
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({
    error: { code: 'RESOURCE_NOT_FOUND' },
  });
  expect(await (await request('stories/', 'HEAD')).text()).toBe('');
});
test.each(['account/', 'stories/1/', 'stories/../private/', 'unknown/'])(
  'не открывает неподдерживаемый путь %s',
  async (path) => {
    const response = await request(path);
    expect(response.status).toBe(404);
    expect(readCatalogResponse).not.toHaveBeenCalled();
    expect(readPublicStory).not.toHaveBeenCalled();
  },
);
