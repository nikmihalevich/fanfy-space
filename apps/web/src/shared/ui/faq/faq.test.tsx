import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { Faq, type FaqRootProps } from '.';

function group(props: Omit<FaqRootProps, 'children'> = {}) {
  render(
    <Faq.Root {...props}>
      <Faq.Item value="one" question="Первый вопрос" answer="Первый ответ" />
      <Faq.Item
        value="two"
        question="Второй вопрос"
        answer="Второй ответ"
        as="h4"
      />
    </Faq.Root>,
  );
  return screen.getAllByRole('button');
}

describe('Faq', () => {
  it.each([
    'Короткий вопрос?',
    'Можно ли использовать главы в нескольких историях?',
  ])(
    'оставляет текст вопроса доступным именем, скрывает стрелку: %s',
    (question) => {
      render(
        <Faq.Root>
          <Faq.Item value="one" question={question} answer="Ответ" />
        </Faq.Root>,
      );
      const trigger = screen.getByRole('button', { name: question });
      expect(trigger.querySelector('svg')).toHaveAttribute(
        'aria-hidden',
        'true',
      );
    },
  );

  it('связывает вопрос с ответом и закрывается повторным нажатием', async () => {
    const user = userEvent.setup();
    const [button] = group();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Первый ответ')).not.toBeInTheDocument();
    await user.click(button);
    const panel = screen.getByRole('region', { name: 'Первый вопрос' });
    expect(panel).toHaveTextContent('Первый ответ');
    expect(button).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('aria-labelledby', button.id);
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('поддерживает Tab, Enter и пробел', async () => {
    const user = userEvent.setup();
    const [first, second] = group();
    await user.tab();
    expect(first).toHaveFocus();
    for (const key of ['{Enter}', '{Enter}', ' ', ' ']) {
      const open = first.getAttribute('aria-expanded') === 'true';
      await user.keyboard(key);
      expect(first).toHaveAttribute('aria-expanded', String(!open));
    }
    await user.tab();
    expect(second).toHaveFocus();
  });

  it('использует h3 по умолчанию и учитывает выбранный уровень', () => {
    const [first, second] = group();
    expect(
      within(screen.getByRole('heading', { level: 3 })).getByRole('button'),
    ).toBe(first);
    expect(
      within(screen.getByRole('heading', { level: 4 })).getByRole('button'),
    ).toBe(second);
  });

  it('по умолчанию оставляет открытым только один вопрос', async () => {
    const user = userEvent.setup();
    const [first, second] = group({ defaultValue: ['one', 'two'] });
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(second).toHaveAttribute('aria-expanded', 'false');
    await user.click(second);
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(second).toHaveAttribute('aria-expanded', 'true');
    await user.click(second);
    expect(second).toHaveAttribute('aria-expanded', 'false');
  });

  it('в режиме multiple позволяет раскрывать вопросы независимо', async () => {
    const user = userEvent.setup();
    const [first, second] = group({ multiple: true, defaultValue: ['one'] });
    await user.click(second);
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(second).toHaveAttribute('aria-expanded', 'true');
    await user.click(first);
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(second).toHaveAttribute('aria-expanded', 'true');
  });
});
