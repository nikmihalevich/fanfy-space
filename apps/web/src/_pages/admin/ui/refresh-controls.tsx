import { useEffect, useState } from 'react';
import { Pause, Play, RefreshCw } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Tooltip, TooltipProvider } from '@/shared/ui/tooltip';
import { t } from '../config/labels';
import { elapsed, stamp } from '../model/time';

function Freshness({ receivedAt }: { receivedAt: number }) {
  const [age, setAge] = useState(() => Date.now() - receivedAt);
  useEffect(() => {
    const timer = window.setInterval(
      () => setAge(Date.now() - receivedAt),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [receivedAt]);
  return age < 1000
    ? 'Обновлено только что'
    : `Обновлено ${elapsed(age)} назад`;
}

type Props = {
  receivedAt?: number;
  snapshotAt?: string;
  refreshing: boolean;
  onRefresh: () => void;
  auto?: { paused: boolean; onPause: (paused: boolean) => void };
};

export function RefreshControls({
  receivedAt,
  snapshotAt,
  refreshing,
  onRefresh,
  auto,
}: Props) {
  const timestamp =
    snapshotAt ??
    (receivedAt !== undefined ? new Date(receivedAt).toISOString() : undefined);
  const action = auto?.paused ? 'Возобновить' : 'Приостановить';
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {receivedAt !== undefined && timestamp && (
        <div className="grid gap-0.5">
          {auto?.paused && <span>На паузе</span>}
          <time
            dateTime={timestamp}
            title={`${stamp(timestamp)} UTC`}
            className="tabular-nums"
          >
            <Freshness key={receivedAt} receivedAt={receivedAt} />
          </time>
        </div>
      )}
      <div className="flex gap-2">
        <TooltipProvider>
          {auto && (
            <Tooltip side="bottom" label={action}>
              <Button
                variant="outline"
                aria-label={action}
                onClick={() => auto.onPause(!auto.paused)}
              >
                {auto.paused ? <Play size={16} /> : <Pause size={16} />}
              </Button>
            </Tooltip>
          )}
          <Tooltip side="bottom" label={t('refresh')}>
            <Button
              variant="outline"
              aria-label={t('refresh')}
              aria-busy={refreshing}
              disabled={refreshing}
              onClick={onRefresh}
            >
              <RefreshCw
                size={16}
                className={
                  refreshing
                    ? 'motion-safe:animate-spin motion-safe:[animation-delay:150ms]'
                    : undefined
                }
              />
            </Button>
          </Tooltip>
        </TooltipProvider>
      </div>
    </div>
  );
}
