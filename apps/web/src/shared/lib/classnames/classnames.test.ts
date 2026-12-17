import { expect, test } from 'vitest';

import { cn } from './classnames';

test('объединяет условные классы и разрешает конфликты Tailwind', () => {
  expect(cn('px-4 py-2', false, { 'font-bold': true }, 'px-6')).toBe(
    'py-2 font-bold px-6',
  );
});
