import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ReturnToStory } from './return-to-story';

const router = { replace: vi.fn(), back: vi.fn() };
let query = '';
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(query),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const book = '00000000-0000-4000-8000-000000000002';
const chapter = '00000000-0000-4000-8000-000000000004';

test('в новой вкладке открывает конкретную книгу и главу', () => {
  vi.stubGlobal('navigation', undefined);
  query = `from=story&book=${book}&chapter=${chapter}`;
  render(<ReturnToStory />);
  fireEvent.click(screen.getByRole('button'));
  expect(router.replace).toHaveBeenCalledWith(
    `/stories/${book}/?chapter=${chapter}`,
  );
  expect(router.back).not.toHaveBeenCalled();
});

test('не возвращает на постороннюю страницу из истории', () => {
  vi.stubGlobal('navigation', {
    currentEntry: { index: 1 },
    entries: () => [{ url: `${location.origin}/library/` }],
  });
  query = 'from=story&target=new';
  render(<ReturnToStory />);
  fireEvent.click(screen.getByRole('button'));
  expect(router.replace).toHaveBeenCalledWith('/stories/new/');
  expect(router.back).not.toHaveBeenCalled();
});

test.each([
  '',
  'from=story',
  'from=story&target=https://example.org',
  `from=story&book=../admin&chapter=${chapter}`,
  `from=story&book=${book}&chapter=../admin`,
])('без допустимого назначения скрывает возврат: %s', (value) => {
  query = value;
  render(<ReturnToStory />);
  expect(screen.queryByRole('button')).toBeNull();
});
