import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { Timeline } from './activity';
import { t } from '../config/labels';

test('выдача роли и начисление глав различаются, события одного дня объединены', () => {
  const record = { createdAt: '2026-12-19T13:00:00.000Z', kind: 'grant' };
  render(
    <Timeline
      compact
      rows={[
        { ...record, id: crypto.randomUUID(), event: 'audit' },
        {
          ...record,
          id: crypto.randomUUID(),
          event: 'ledger',
          available: 5,
          reserved: 0,
        },
        {
          ...record,
          id: crypto.randomUUID(),
          event: 'registration',
          kind: undefined,
          createdAt: '2026-12-18T23:59:59.999Z',
        },
      ]}
    />,
  );
  expect(screen.getAllByRole('heading')).toHaveLength(2);
  expect(screen.getByText(t('promote'))).toBeVisible();
  expect(screen.getByText('Начисление')).toBeVisible();
  expect(screen.getByText('Доступно: +5 · Резерв: 0')).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
});
