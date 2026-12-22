import { useState } from 'react';
import { studioCommand, type ConsoleRow } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { changeConsole, denied, fetchConsole } from '../../api/console';
import { providers } from '../../model/studio';

export type SettlementAccess = {
  actor: string;
  owner?: boolean;
  csrf: string;
  saved: () => void;
  clear: () => void;
};
export function Settlement({
  record,
  actor,
  owner,
  csrf,
  saved,
  clear,
}: SettlementAccess & { record: ConsoleRow }) {
  const [actual, set] = useState(''),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const { id, status, currency, provider } = record;
  if (
    !owner ||
    !currency ||
    record.cost != null ||
    !(
      status === 'unknown' ||
      status === 'succeeded' ||
      (status === 'failed' && record.sent)
    )
  )
    return null;
  const name =
    provider === 'openrouter' || provider === 'polza'
      ? providers[provider].name
      : provider;
  const command = { type: 'settle', id, actual } as const;
  const valid = studioCommand.shape.command.safeParse(command).success;
  async function submit() {
    if (
      busy ||
      !valid ||
      !confirm(
        `Сверили списание в кабинете ${name}? Подтвердить ${actual} ${currency} за запрос ${id}? Отменить сверку нельзя.`,
      )
    )
      return;
    wait(true);
    fail('');
    try {
      // В журнале нет ревизии студии. Читаем её только для подтверждённой сверки.
      const { data } = await fetchConsole(
        { section: 'providers' },
        new AbortController().signal,
        { actor, csrf },
      );
      if (!data.studio) {
        clear();
        return;
      }
      const receipt = await changeConsole(
        {
          action: 'studio',
          revision: data.studio.revision,
          requestKey: crypto.randomUUID(),
          command,
        },
        csrf,
      );
      if (receipt.issue) fail(receipt.issue);
      else {
        saved();
        return;
      }
    } catch (e) {
      if (denied(e)) clear();
      else
        fail(
          'Не удалось подтвердить расход. Обновите журнал и проверьте сумму перед повтором.',
        );
    }
    wait(false);
  }
  return (
    <section className="grid gap-3 rounded-xl bg-muted p-4 text-sm">
      <p>
        Расход не подтверждён. Сохранён резерв {record.ceiling} {currency}.
        Сверьте списание в кабинете {name}. Если списания не было, введите 0.
      </p>
      <label className="grid gap-2">
        Фактический расход, {currency}
        <Input
          inputMode="decimal"
          disabled={busy}
          value={actual}
          aria-invalid={!!actual && !valid}
          onChange={(e) => set(e.target.value.replace(',', '.'))}
        />
      </label>
      {actual && !valid && (
        <p role="alert">
          Укажите сумму от 0 до 1 000 000, до 12 знаков после запятой.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <Button disabled={!valid || busy} onClick={submit}>
        Подтвердить расход
      </Button>
    </section>
  );
}
