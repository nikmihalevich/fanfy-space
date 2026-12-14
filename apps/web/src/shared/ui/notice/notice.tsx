import { CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '../../lib/classnames';

export function Notice({
  children,
  tone = 'neutral',
  role,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'danger' | 'success';
  role?: 'status' | 'alert';
}) {
  const Icon =
    tone === 'danger' ? TriangleAlert : tone === 'success' ? CircleCheck : Info;
  return (
    <div
      role={role}
      className={cn(
        'flex min-w-0 items-start gap-3 rounded-xl border bg-background p-4 text-sm [overflow-wrap:anywhere]',
        tone === 'danger'
          ? 'border-destructive text-destructive'
          : 'border-border text-foreground',
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          'mt-0.5 size-4 shrink-0',
          tone === 'success' && 'text-success',
          tone === 'neutral' && 'text-muted-foreground',
        )}
      />
      <div className="min-w-0 space-y-2">{children}</div>
    </div>
  );
}
