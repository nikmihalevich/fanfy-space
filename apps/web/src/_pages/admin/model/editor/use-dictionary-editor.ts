import { useState } from 'react';
import type { AdminCommand, MergeImpact } from '@fanfy/api-contracts/admin';
import { AuthoringRequestError } from '@/shared/api';
import { previewMerge, saveDecision } from '../../api/dictionary';
import type { Entry, Item } from '../items';
import {
  entryCommand,
  entryPair,
  rejectCommand,
  targetCommand,
} from './dictionary-commands';

export type EditorOptions = {
  item: Item;
  csrf: string;
  saved: () => void;
  refresh: () => void;
};

export function useDictionaryEditor({
  item,
  csrf,
  saved,
  refresh,
}: EditorOptions) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState<AdminCommand>();
  const [target, setTarget] = useState<Entry>();
  const [impact, setImpact] = useState<MergeImpact>();

  function failure(reason: unknown, command?: AdminCommand) {
    if (reason instanceof AuthoringRequestError && reason.status < 500) {
      setRetry(undefined);
      if ([401, 403].includes(reason.status)) return refresh();
      setError(
        reason.status === 409
          ? 'Запись изменилась или название уже занято. Обновите список или выберите существующее значение.'
          : 'Проверьте длину названий и повторы синонимов.',
      );
    } else if (command) {
      setRetry(command);
      setError('Результат сохранения неизвестен. Повторите тот же запрос.');
    } else
      setError(
        'Не удалось получить предварительный расчёт. Попробуйте ещё раз.',
      );
  }

  async function submit(command: AdminCommand) {
    setBusy(true);
    setError('');
    try {
      await saveDecision(command, csrf);
      setRetry(undefined);
      saved();
    } catch (reason) {
      failure(reason, command);
    } finally {
      setBusy(false);
    }
  }

  async function choose(entry?: Entry) {
    setTarget(entry);
    setImpact(undefined);
    if (!entry) return;
    setError('');
    if (!('kind' in item)) return;
    setBusy(true);
    try {
      setImpact(await previewMerge(entryPair(item, entry), csrf));
    } catch (reason) {
      failure(reason);
    } finally {
      setBusy(false);
    }
  }

  function confirm(addAlias: boolean) {
    if (!target) return;
    const command = targetCommand(item, target, impact, addAlias);
    if (command) void submit(command);
  }

  return {
    busy,
    error,
    retry: retry && (() => void submit(retry)),
    save: (form: FormData) => void submit(entryCommand(item, form)),
    reject: () => void submit(rejectCommand(item)),
    picker: { target, impact, choose, confirm },
  };
}
