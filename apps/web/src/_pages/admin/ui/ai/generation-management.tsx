import { useState } from 'react';
import { Power } from 'lucide-react';
import {
  bookBudget,
  type Provider,
  type StudioState,
} from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { providers, type Workspace } from '../../model/studio';
import { disclosure } from '../controls';
import { audienceModes, GenerationAccess } from './generation-access';

export function generationStatus(studio: StudioState) {
  if (studio.paused) return 'Генерация приостановлена';
  return studio.bookLimit !== undefined
    ? 'ИИ-генерация включена'
    : 'ИИ-генерация выключена';
}

function RecoveryBudget({
  studio,
  busy,
  send,
  provider,
}: Workspace & { provider: Provider }) {
  const { unit, name } = providers[provider];
  const changed = studio.bookProvider && studio.bookProvider !== provider;
  const [amount, setAmount] = useState(changed ? '' : (studio.bookLimit ?? ''));
  const value = amount.trim().replace(',', '.');
  const valid = bookBudget.safeParse(value).success;
  return (
    <>
      {changed && (
        <p>
          Провайдер памяти изменился. Укажите новый бюджет для {name}.
          Автоматического пересчёта нет.
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-0 gap-2 font-medium">
          На одну книгу, {unit}
          <Input
            inputMode="decimal"
            value={amount}
            disabled={busy}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={!valid && !!amount}
          />
        </label>
        <Button
          variant="outline"
          disabled={
            busy ||
            studio.paused ||
            !valid ||
            (!changed && value === studio.bookLimit)
          }
          onClick={() => {
            const action =
              value === '0'
                ? 'Выключить восстановление памяти?'
                : `Разрешить расходы до ${value} ${unit} на книгу через ${name}?`;
            if (
              confirm(
                `${action} Настройка затронет и ожидающие шаги. Уже отправленные запросы могут быть оплачены.`,
              )
            )
              void send({ type: 'activate', bookLimit: value });
          }}
        >
          Сохранить бюджет
        </Button>
      </div>
      {!valid && amount && (
        <p role="alert">
          Введите сумму до 1 000 000 с точностью до 12 знаков после запятой или
          0.
        </p>
      )}
      <p className="text-muted-foreground">
        Укажите 0, чтобы выключить восстановление. Уже потраченные на книгу
        средства учитываются в бюджете.
      </p>
    </>
  );
}

export function GenerationManagement(w: Workspace) {
  const { studio, busy, send, error } = w;
  const saved = studio.audience ?? 'owners';
  const [selected, select] = useState(saved);
  const active = studio.bookLimit !== undefined;
  const memory = studio.books?.find((b) => b.scenario === 'memory')
    ?.activations[0];
  const provider = studio.models.find(
    (m) => m.id === memory?.config.model,
  )?.provider;
  const budget =
    studio.bookLimit && studio.bookLimit !== '0' && studio.bookProvider
      ? `${studio.bookLimit} ${providers[studio.bookProvider].unit} на книгу`
      : 'Выключено';
  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-surface p-4 sm:p-5">
        <div className="min-w-0 flex-1 basis-72 space-y-1">
          <h2 className="flex items-center gap-2 font-semibold">
            <Power size={18} aria-hidden /> Генерация для авторов
          </h2>
          <p className="text-sm text-muted-foreground">
            {studio.paused
              ? 'Действует общая пауза. Возобновить генерацию можно в шапке студии.'
              : active
                ? 'Запросы к моделям оплачиваются по тарифам провайдеров. Для каждой книги нужно согласие автора.'
                : selected !== saved
                  ? 'Сохраните выбранный доступ или верните прежний вариант перед включением.'
                  : 'После включения авторы смогут создавать главы с ИИ. Провайдеры взимают плату за запросы.'}
          </p>
        </div>
        {!active && (
          <Button
            disabled={busy || studio.paused || selected !== saved}
            className="h-auto min-h-11 max-w-full whitespace-normal"
            onClick={() => {
              if (
                confirm(
                  `Включить платную ИИ-генерацию? Доступ: «${audienceModes[saved][0]}». Для каждой книги нужно согласие автора. Сама проверка не отправит платных запросов.`,
                )
              )
                void send({ type: 'activate', bookLimit: '0' });
            }}
          >
            Проверить и включить
          </Button>
        )}
      </div>
      {studio.memoryIssue && error === studio.memoryIssue && (
        <p role="alert" className="text-sm text-destructive">
          Изменения не применены. Исправьте промпт памяти.
        </p>
      )}
      <GenerationAccess {...w} selected={selected} select={select} />
      <details className="rounded-xl border border-border px-2 py-1">
        <summary className={disclosure}>Дополнительные настройки</summary>
        <div className="space-y-3 px-2 pt-2 pb-4 text-sm">
          <h3 className="font-medium">Бюджет на восстановление памяти книги</h3>
          <p className="text-muted-foreground">
            Если для продолжения книги нужно заново обработать предыдущие главы,
            ИИ может выполнить дополнительные платные запросы. Для обычного
            обновления памяти после новой главы этот бюджет не нужен.
          </p>
          <p role="status">Восстановление памяти: {budget}</p>
          {!active ? (
            <p>Бюджет можно задать после включения генерации.</p>
          ) : provider ? (
            <RecoveryBudget
              key={`${provider}:${studio.bookProvider}:${studio.bookLimit}`}
              {...w}
              provider={provider}
            />
          ) : (
            <p>
              Чтобы изменить бюджет, выберите модель в сценарии «Обновление
              памяти».
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
