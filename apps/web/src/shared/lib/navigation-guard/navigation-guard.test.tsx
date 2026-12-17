import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

import {
  NavigationGuardProvider,
  useNavigationBlocker,
  useNavigationGuard,
} from './navigation-guard';

function Blocker({ blocked }: { blocked: boolean }) {
  useNavigationBlocker(blocked, 'Продолжить переход?');
  return null;
}

function Navigation({ preventDefault }: { preventDefault: () => void }) {
  const guard = useNavigationGuard();
  return <button onClick={() => guard({ preventDefault })}>Перейти</button>;
}

test('без блокирующей формы навигация не требует подтверждения', () => {
  const confirm = vi.spyOn(window, 'confirm');
  const preventDefault = vi.fn();
  render(
    <NavigationGuardProvider>
      <Blocker blocked={false} />
      <Navigation preventDefault={preventDefault} />
    </NavigationGuardProvider>,
  );
  fireEvent.click(screen.getByRole('button'));
  expect(confirm).not.toHaveBeenCalled();
  expect(preventDefault).not.toHaveBeenCalled();
});

test('отмена блокирует переход, согласие не меняет состояние формы', () => {
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  const preventDefault = vi.fn();
  render(
    <NavigationGuardProvider>
      <Blocker blocked />
      <Navigation preventDefault={preventDefault} />
    </NavigationGuardProvider>,
  );
  fireEvent.click(screen.getByRole('button'));
  expect(preventDefault).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button'));
  expect(preventDefault).toHaveBeenCalledTimes(1);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(confirm).toHaveBeenCalledWith('Продолжить переход?');
});

test('сохранение и размонтирование удаляют прежний blocker', () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const preventDefault = vi.fn();
  const tree = (blocked: boolean, mounted = true) => (
    <NavigationGuardProvider>
      {mounted && <Blocker blocked={blocked} />}
      <Navigation preventDefault={preventDefault} />
    </NavigationGuardProvider>
  );
  const { rerender } = render(tree(true));
  rerender(tree(false));
  fireEvent.click(screen.getByRole('button'));
  expect(confirm).not.toHaveBeenCalled();
  rerender(tree(true));
  rerender(tree(true, false));
  fireEvent.click(screen.getByRole('button'));
  expect(confirm).not.toHaveBeenCalled();
});

test('отдельная оболочка не наследует чужую блокировку', () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const preventDefault = vi.fn();
  render(
    <>
      <NavigationGuardProvider>
        <Blocker blocked />
      </NavigationGuardProvider>
      <NavigationGuardProvider>
        <Navigation preventDefault={preventDefault} />
      </NavigationGuardProvider>
    </>,
  );
  fireEvent.click(screen.getByRole('button'));
  expect(confirm).not.toHaveBeenCalled();
});
