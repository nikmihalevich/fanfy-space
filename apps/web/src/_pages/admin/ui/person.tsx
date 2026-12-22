import { createContext, useContext } from 'react';
import { Eye, EyeOff, UserRound } from 'lucide-react';
import type { ConsoleResult, ConsoleRow } from '@fanfy/api-contracts/admin';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { t } from '../config/labels';
import { Status } from './record-meta';

export const PeopleContext = createContext<{
  data: ConsoleResult;
  masked: boolean;
  togglePrivacy: () => void;
} | null>(null);
export function usePeople() {
  const context = useContext(PeopleContext);
  if (!context) throw new Error('Missing PeopleContext');
  return context;
}
export function PrivacyButton() {
  const { masked, togglePrivacy } = usePeople();
  const Icon = masked ? EyeOff : Eye;
  const name = t(masked ? 'hiddenEmail' : 'hideEmail');
  return (
    <Button
      variant={masked ? 'outline' : 'ghost'}
      className="shrink-0 px-2"
      aria-label={name}
      title={name}
      aria-pressed={masked}
      onClick={togglePrivacy}
    >
      <Icon size={17} />
      <span className="hidden lg:inline">{name}</span>
    </Button>
  );
}
const palette = [
  'bg-muted text-foreground',
  'bg-[var(--color-accent-soft)] text-accent',
  'bg-accent text-accent-foreground',
];
type PersonData = NonNullable<ConsoleResult['people']>[string];
export function Person({
  id,
  density = 'full',
  row,
  person,
  expanded = false,
  statusColumn = false,
}: {
  id: string;
  density?: 'full' | 'compact' | 'minimal';
  row?: ConsoleRow;
  person?: PersonData;
  expanded?: boolean;
  statusColumn?: boolean;
}) {
  const { data, masked } = usePeople();
  const info = person ?? data.people?.[id];
  const status = info?.status ?? row?.status;
  const role =
    info?.role ?? (row?.owner ? 'owner' : row?.admin ? 'admin' : 'user');
  const address = (!masked && data.actorOwner && info?.email) || info?.mask;
  const initials = address
    ?.split('@')[0]
    ?.match(/\p{L}/gu)
    ?.slice(0, 2)
    .join('')
    .toUpperCase();
  const full = density === 'full',
    minimal = density === 'minimal';
  const short = id.slice(0, 8);
  const color = palette[parseInt(short, 16) % palette.length];
  return (
    <span
      className={`flex min-w-0 items-center gap-2.5 text-left ${expanded ? 'w-full' : minimal ? 'max-w-36' : full ? 'max-w-[min(14rem,48vw)] 2xl:max-w-72' : 'max-w-52'}`}
    >
      <span
        aria-hidden
        className={`grid shrink-0 place-items-center rounded-full font-semibold ${minimal ? 'size-6 text-[10px]' : full ? 'size-10 text-sm' : 'size-8 text-xs'} ${color}`}
      >
        {initials || <UserRound size={16} />}
      </span>
      <span className="min-w-0">
        <span
          className={`block font-medium ${expanded || !address ? '[overflow-wrap:anywhere] whitespace-normal' : 'truncate'}`}
        >
          {address || t(status === 'purged' ? 'purged' : 'noEmail')}
        </span>
        <span
          className={
            full
              ? 'mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground'
              : address
                ? 'sr-only'
                : 'block font-mono text-xs'
          }
        >
          <code>{short}</code>
          {full && role !== 'user' && <Badge>{t(role)}</Badge>}
          {full && status && status !== 'active' && status !== 'purged' && (
            <span className={statusColumn ? 'md:hidden' : undefined}>
              <Status status={status} />
            </span>
          )}
          {full && id === data.actor && (
            <Badge variant="accent">{t(expanded ? 'myAccount' : 'you')}</Badge>
          )}
        </span>
      </span>
    </span>
  );
}
