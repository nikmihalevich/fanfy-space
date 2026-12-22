import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { consoleResult } from '@fanfy/api-contracts/admin';
import { Person, PeopleContext } from './person';
import { consoleCopy } from '../config/messages';

test('при маскировании подпись и инициалы меняются вместе во всех плотностях', () => {
  const id = crypto.randomUUID();
  const email = 'xy@example.invalid',
    mask = 'x••••@example.invalid';
  const data = consoleResult.parse({
    actor: crypto.randomUUID(),
    actorOwner: true,
    pending: 0,
    version: 'test',
    environment: 'local',
    more: false,
    rows: [],
    people: { [id]: { role: 'admin', status: 'blocked', email, mask } },
  });
  const view = (masked: boolean) => (
    <PeopleContext value={{ data, masked, togglePrivacy: () => {} }}>
      {(['full', 'compact', 'minimal'] as const).map((density) => (
        <Person key={density} id={id} density={density} />
      ))}
    </PeopleContext>
  );
  const { container, rerender } = render(view(false));
  expect(screen.getAllByText('XY')).toHaveLength(3);
  expect(screen.getAllByText(email)).toHaveLength(3);
  expect(screen.getAllByText(consoleCopy.admin[0])).toHaveLength(1);
  expect(screen.getAllByText(consoleCopy.blocked[0])).toHaveLength(1);
  rerender(view(true));
  expect(container.innerHTML).not.toContain(email);
  expect(screen.queryByText('XY')).toBeNull();
  expect(screen.getAllByText('X')).toHaveLength(3);
  expect(screen.getAllByText(mask)).toHaveLength(3);
});

test('подписи аккаунтов, приватность и раскрытие переведены на четыре языка', () => {
  for (const key of [
    'noEmail',
    'hideEmail',
    'hiddenEmail',
    'privateLookup',
    'ownerLookup',
    'grantReveal',
    'revokeReveal',
    'grantHint',
    'revokeHint',
    'revealEmail',
    'revealOnce',
    'copyEmail',
    'copyLink',
    'copiedValue',
    'copyFailed',
    'lastLogin',
    'bookCount',
    'generationCount',
  ] as const) {
    expect(consoleCopy[key]).toHaveLength(4);
    expect(consoleCopy[key].every((value) => value.trim())).toBe(true);
  }
});
