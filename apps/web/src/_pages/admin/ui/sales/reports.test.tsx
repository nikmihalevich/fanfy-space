import { render, screen, fireEvent } from '@testing-library/react';
import { expect, test } from 'vitest';
import { consoleQuery, consoleResult } from '@fanfy/api-contracts/admin';
import { Revenue } from './reports';

const query = consoleQuery.parse({ section: 'revenue' });
const report = {
  from: '2026-12-01',
  until: '2026-12-02',
  offers: [],
  totals: [
    {
      test: false,
      currency: 'EUR',
      precision: 2,
      amount: '9007199254740993',
      orders: 2,
      chapters: 40,
      bonus: 1,
      newBuyers: 1,
      returning: 0,
      day: null,
      packageId: null,
      title: null,
    },
  ],
};

test('средний чек округляется без потери точности, последний день включён', () => {
  render(<Revenue report={report} query={query} />);
  const average = screen.getByText('Средний чек').nextElementSibling;
  expect(average?.textContent?.replace(/\s/g, '')).toBe('45035996273704,97€');
  fireEvent.click(screen.getByRole('button', { name: 'Свой период' }));
  const end = screen.getByLabelText(/По · UTC/);
  expect(end).toHaveValue('2026-12-01');
  expect(screen.getByText(/1 декабря 2026.*UTC/)).toBeVisible();
  fireEvent.change(end, { target: { value: '' } });
  expect(screen.getByText('Выберите дату')).toBeVisible();
  fireEvent.change(end, { target: { value: '2027-12-02' } });
  expect(screen.queryByText('Выберите дату')).toBeNull();
  expect(screen.getByText(/2 декабря 2027/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Применить' }));
  expect(screen.getByRole('alert')).toHaveTextContent('366');
});

test('ось включает нулевые дни, переключение валют и тестовых оплат не смешивает суммы', () => {
  const total = report.totals[0];
  render(
    <Revenue
      query={query}
      report={{
        ...report,
        until: '2026-12-04',
        totals: [
          total,
          { ...total, currency: 'USD', amount: '600' },
          { ...total, currency: 'USD', amount: '600', day: '2026-12-02' },
          { ...total, test: true, currency: 'RUB', amount: '1000' },
        ],
      }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Показать USD' }));
  expect(screen.getByText('На графике')).toBeVisible();
  expect(screen.getByRole('figure')).toHaveTextContent(/3,00\s*\$/);
  expect(screen.getByRole('figure')).toHaveTextContent('2026-12-01');
  expect(screen.getByRole('figure')).toHaveTextContent('2026-12-03');
  expect(screen.getAllByText('0 опл.')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Тестовые оплаты' }));
  expect(screen.queryByRole('button', { name: 'Показать USD' })).toBeNull();
  expect(screen.getByText('Тестовые оплаты · RUB')).toBeVisible();
});
test('контракт запрещает отчёт для администратора и слишком длинный период', () => {
  const payload = {
    actor: crypto.randomUUID(),
    actorOwner: true,
    version: 'test',
    environment: 'local',
    pending: 0,
    rows: [],
    more: false,
    revenue: report,
  };
  expect(consoleResult.safeParse(payload).success).toBe(true);
  expect(
    consoleResult.safeParse({ ...payload, actorOwner: false }).success,
  ).toBe(false);
  expect(
    consoleQuery.safeParse({
      ...query,
      from: '2025-01-01',
      until: '2026-01-03',
    }).success,
  ).toBe(false);
});
