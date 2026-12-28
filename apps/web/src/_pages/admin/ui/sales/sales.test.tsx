import {
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import {
  consoleQuery,
  consoleResult,
  type SalesCatalog,
} from '@fanfy/api-contracts/admin';
import { Sales } from './sales';
import { OfferPreview } from './offer-preview';

function fixture() {
  const catalog: SalesCatalog = {
    offers: [],
    orderCurrencies: ['RUB'],
    currencies: ['RUB', 'USD', 'GBP'].map((code, i) => ({
      code,
      precision: 2,
      enabled: i !== 2,
      preferred: i === 0,
      regions: i === 0 ? ['RU'] : [],
    })),
    packages: ['Роман', 'Пролог'].map((ru, i) => ({
      id: crypto.randomUUID(),
      titles: { ru },
      status: 'visible',
      recommended: !i,
      chapters: 40,
      image: null,
      prices: { RUB: '59900', USD: '699' },
    })),
  };
  const data = consoleResult.parse({
    actor: crypto.randomUUID(),
    actorOwner: true,
    version: 'test',
    environment: 'local',
    pending: 0,
    rows: [],
    more: false,
    catalog,
    sales: { mode: 'testing', revision: 1 },
  });
  return {
    catalog,
    revision: 1,
    context: {
      data,
      query: consoleQuery.parse({ section: 'sales' }),
      csrf: 'test',
      clear: vi.fn(),
      saved: vi.fn(),
    },
  };
}
const button = (name: string) => screen.getByRole('button', { name });
test('новый пакет: количество глав проверяется после взаимодействия', async () => {
  const user = userEvent.setup();
  render(<Sales {...fixture()} />);
  await user.click(button('Добавить пакет'));
  const chapters = screen.getByPlaceholderText('1–1 000 000');
  expect(chapters).not.toHaveAttribute('aria-invalid', 'true');
  expect(screen.queryByText('К полю с ошибкой')).toBeNull();
  expect(button('Добавить в список')).toBeDisabled();
  await user.click(chapters);
  await user.tab();
  await user.click(button('К полю с ошибкой'));
  expect(chapters).toHaveFocus();
  await user.type(chapters, '0');
  expect(chapters).toHaveAttribute('aria-invalid', 'true');
  await user.clear(chapters);
  await user.type(chapters, '5');
  expect(screen.queryByText('К полю с ошибкой')).toBeNull();
  expect(button('Добавить в список')).toBeEnabled();
});
test('новый промокод: ошибки после взаимодействия, сначала код, затем название', async () => {
  const user = userEvent.setup();
  const { container } = render(<Sales {...fixture()} />);
  await user.click(button('Промокоды'));
  await user.click(button('Создать промокод'));
  for (const field of container.querySelectorAll<HTMLElement>('label,button'))
    field.scrollIntoView = vi.fn();
  expect(container.querySelector('[aria-invalid=true]')).toBeNull();
  expect(screen.queryByText('К полю')).toBeNull();
  const code = screen.getByRole('textbox', { name: /^Код/ });
  await user.type(code, 'A');
  await user.tab();
  await user.click(button('К полю'));
  await waitFor(() => expect(code).toHaveFocus());
  await user.type(code, 'BC');
  await user.click(button('К полю'));
  await waitFor(() =>
    expect(screen.getByLabelText('Название · Русский')).toHaveFocus(),
  );
});
test('таблица сохраняет черновики вкладок и показывает старые и новые цены перед отправкой', async () => {
  const user = userEvent.setup();
  const props = fixture();
  const view = render(<Sales {...props} />);
  fireEvent.change(screen.getByLabelText('Роман RUB'), {
    target: { value: '649' },
  });
  fireEvent.change(screen.getByLabelText('Пролог USD'), {
    target: { value: '9,99' },
  });
  fireEvent.keyDown(button('Переместить Пролог'), { key: 'ArrowUp' });
  await user.click(button('Валюты'));
  fireEvent.change(screen.getByLabelText('Страны для USD'), {
    target: { value: 'RU' },
  });
  expect(screen.getAllByText(/RU указана/)).toHaveLength(2);
  expect(button('Сохранить валюты')).toBeDisabled();
  await user.click(button('К полю'));
  expect(screen.getByLabelText('Страны для RUB')).toHaveFocus();
  await user.click(button('Пакеты глав'));
  expect(screen.getByLabelText('Роман RUB')).toHaveValue('649');
  await user.click(button('Сохранить изменения пакетов'));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('Роман · RUB: 599,00 → 649,00');
  expect(dialog).toHaveTextContent('Пролог · USD: 6,99 → 9,99');
  expect(dialog).toHaveTextContent('Пролог · позиция: 2 → 1');
  expect(props.context.saved).not.toHaveBeenCalled();
  await user.keyboard('{Escape}');
  view.rerender(<Sales {...props} revision={2} />);
  expect(screen.getByText(/Каталог изменился/)).toBeVisible();
  expect(screen.getByLabelText('Роман RUB')).toHaveValue('649');
});
test('переход к неверной цене возвращает нужную группу валют', async () => {
  const user = userEvent.setup();
  const props = fixture();
  props.catalog.currencies.push({
    code: 'EUR',
    enabled: true,
    preferred: false,
    regions: [],
    precision: 2,
  });
  render(<Sales {...props} />);
  await user.click(button('EUR'));
  fireEvent.change(screen.getByLabelText('Пролог EUR'), {
    target: { value: '0' },
  });
  await user.click(button('RUB · USD · GBP'));
  expect(screen.getByText('Ошибок: 1 · Готовых изменений: 0')).toBeVisible();
  await user.click(button('К полю'));
  await waitFor(() =>
    expect(screen.getByLabelText('Пролог EUR')).toHaveFocus(),
  );
});
test('удаление валют с заказами и ценами заблокировано, свободная требует подтверждения', async () => {
  const user = userEvent.setup();
  render(<Sales {...fixture()} />);
  await user.click(button('Валюты'));
  for (const [code, reason] of [
    ['RUB', 'есть заказы'],
    ['USD', 'Есть цены'],
    ['GBP', 'Удалить GBP?'],
  ]) {
    await user.click(button(`Удалить ${code}`));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(reason);
    if (code === 'GBP') {
      expect(
        within(dialog).getByLabelText('Причина (необязательно)'),
      ).toHaveValue('');
      expect(
        within(dialog).getByRole('button', { name: 'Подтвердить' }),
      ).toBeEnabled();
    } else {
      expect(
        within(dialog).queryByRole('button', { name: 'Подтвердить' }),
      ).not.toBeInTheDocument();
    }
    await user.keyboard('{Escape}');
  }
});
test('для первой покупки более выгодная акция побеждает промокод', () => {
  const { catalog } = fixture();
  const rules = {
    state: 'live',
    kind: 'discount',
    value: 15,
    code: null,
    starts: null,
    ends: null,
    packages: [],
    currencies: [],
    perAccount: null,
    maximum: null,
    combine: true,
    days: 90,
    audience: 'first',
    titles: { ru: 'Старт' },
    banner: {},
    tone: 'accent',
    countdown: false,
  } as const;
  const offer = { ...rules, packages: [], currencies: [] };
  catalog.offers.push({
    id: crypto.randomUUID(),
    rules: offer,
    used: 0,
    reserved: 0,
  });
  const view = render(
    <OfferPreview
      clock={0}
      catalog={catalog}
      o={{ ...offer, code: 'FAN25', value: 10 }}
      id={null}
    />,
  );
  expect(screen.getAllByText(/Предложение не применяется. Старт/)).toHaveLength(
    2,
  );
  view.rerender(
    <OfferPreview
      clock={0}
      catalog={catalog}
      o={{ ...offer, code: 'FAN25', value: 25 }}
      id={null}
    />,
  );
  expect(screen.getAllByText(/449,25/)).toHaveLength(2);
});
