import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import { HomeHero } from './home-hero';

test('авторский dev-просмотр сохраняет ссылки демо без старого stage', () => {
  render(<HomeHero createHref="/stories/new/?preview=1" preview />);
  expect(screen.getByRole('link', { name: /Попробовать/ })).toHaveAttribute(
    'href',
    '/stories/new?preview=1',
  );
  expect(screen.getByRole('link', { name: 'Мои истории' })).toHaveAttribute(
    'href',
    '/my-stories?preview=1',
  );
});
