import { ArrowRight, Users } from 'lucide-react';
import { aiAudience } from '@fanfy/api-contracts/admin';
import { RadioItem } from '@/shared/ui/radio-item';
import { Button } from '@/shared/ui/button';
import { AdminLink } from '../admin-link';
import { panel, rowStyle } from '../controls';
import { href } from '../../model/navigation';
import type { Workspace } from '../../model/studio';

export const audienceModes = {
  owners: ['Только владельцы', 'Для внутренней проверки настроек.'],
  selected: [
    'Выбранные пользователи',
    'Владельцы и участники группы тестирования.',
  ],
  all: ['Все пользователи', 'Любой аккаунт с главами на балансе.'],
};

type Audience = keyof typeof audienceModes;
export function GenerationAccess({
  studio,
  busy,
  send,
  selected,
  select,
}: Workspace & { selected: Audience; select: (mode: Audience) => void }) {
  const saved = studio.audience ?? 'owners';
  return (
    <div className={`${panel} space-y-4`}>
      <div className={`${rowStyle} justify-between`}>
        <h2 className="flex items-center gap-2 font-semibold">
          <Users size={18} aria-hidden /> Доступ к ИИ-генерации
        </h2>
        <AdminLink
          className="inline-flex min-h-9 items-center gap-1 text-sm font-medium hover:underline"
          href={href('users')}
        >
          Управление пользователями <ArrowRight size={16} aria-hidden />
        </AdminLink>
      </div>
      <fieldset className="grid min-w-0 gap-2 lg:grid-cols-3" disabled={busy}>
        <legend className="sr-only">Кто может создавать главы с ИИ</legend>
        {aiAudience.options.map((mode) => (
          <div
            key={mode}
            className={`rounded-xl border interaction-transition [&_label]:h-full [&_label]:cursor-pointer [&_label]:p-3 ${mode === selected ? 'border-primary bg-muted' : 'border-border hover:bg-surface'}`}
          >
            <RadioItem
              name="audience"
              label={audienceModes[mode][0]}
              description={audienceModes[mode][1]}
              checked={mode === selected}
              onChange={() => select(mode)}
            />
          </div>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="min-w-0 flex-1 basis-72 text-sm text-muted-foreground"
          role="status"
        >
          <p>
            Сохранено:{' '}
            <strong className="font-medium text-foreground">
              {audienceModes[saved][0]}
            </strong>
          </p>
          <p>
            {!studio.bookLimit
              ? 'Режим вступит в силу после включения платной генерации.'
              : 'Изменение коснётся только новых запусков.'}
            {selected === 'selected' &&
              ' Добавляйте участников в карточках пользователей.'}
          </p>
        </div>
        <Button
          disabled={busy || selected === saved}
          onClick={() => void send({ type: 'audience', audience: selected })}
        >
          Сохранить доступ
        </Button>
      </div>
    </div>
  );
}
