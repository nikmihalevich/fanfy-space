import { useState, type ReactNode } from 'react';
import Image from 'next/image';
import { BookMarked, Feather, Library, NotebookPen, Star } from 'lucide-react';
import { Button } from '@/shared/ui/button';

export function Cover({
  image,
  index,
  recommended,
}: {
  image: string | null;
  index: number;
  recommended: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  const Icon = [Feather, NotebookPen, BookMarked, Library][index % 4];
  return image && failed !== image ? (
    <Image
      unoptimized
      src={`data:image/webp;base64,${image}`}
      alt=""
      width={640}
      height={400}
      className="w-full"
      onError={() => setFailed(image)}
    />
  ) : (
    <Icon
      aria-hidden
      className={`size-[34px] text-muted-foreground ${recommended ? 'mt-6' : ''}`}
    />
  );
}

export function PackageCard({
  id,
  image,
  index,
  size,
  title,
  count,
  recommendation,
  action,
  busy,
  select,
  children,
}: {
  id?: string;
  image: string | null;
  index: number;
  size?: number;
  title?: string;
  count: string;
  recommendation?: string;
  action: string;
  busy?: boolean;
  select?: () => void;
  children?: ReactNode;
}) {
  const width =
    size === undefined
      ? 'w-full'
      : `w-[calc(50%-0.25rem)] max-[921px]:min-w-[min(100%,9rem)] max-[921px]:only:min-w-[min(100%,280px)] min-[366px]:w-[calc(50%-0.375rem)] sm:w-[calc(50%-9px)] ${size < 4 ? 'min-[921px]:max-w-[340px] min-[921px]:flex-1' : 'min-[921px]:basis-[calc(25%-13.5px)]'}`;
  return (
    <article
      inert={!select}
      className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-surface sm:rounded-[20px] ${width} ${recommendation ? 'border-primary' : 'border-border'}`}
    >
      <div className="relative grid aspect-[8/5] place-items-center overflow-hidden bg-muted">
        <Cover image={image} index={index} recommended={!!recommendation} />
        {recommendation && (
          <span className="absolute top-1.5 left-1.5 flex max-w-[calc(100%-12px)] items-center gap-1 rounded-full border border-border bg-background px-1.5 py-1 text-[10px] font-semibold sm:top-2.5 sm:left-2.5 sm:px-2.5 sm:text-xs">
            <Star aria-hidden className="size-3 shrink-0" />
            {recommendation}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-2 min-[366px]:p-2.5 sm:p-[18px]">
        <h3 className="text-xl font-semibold tracking-tight sm:text-[28px] sm:leading-tight">
          {title && (
            <span className="mb-1 block text-sm font-medium tracking-normal text-muted-foreground">
              {title}
            </span>
          )}
          {count}
        </h3>
        {children ?? <div className="mt-auto pt-1" />}
        <Button
          id={id ? `pack-${id}` : undefined}
          aria-haspopup="dialog"
          aria-label={`${action} · ${count}${title ? ` · ${title}` : ''}`}
          className="min-h-[46px] w-full scroll-my-24 px-1.5 leading-snug font-semibold max-[366px]:text-[0.8125rem] max-sm:min-h-[calc(2lh+1rem+2px)]"
          variant={recommendation ? 'primary' : 'outline'}
          disabled={busy}
          onClick={select}
        >
          {action}
        </Button>
      </div>
    </article>
  );
}
