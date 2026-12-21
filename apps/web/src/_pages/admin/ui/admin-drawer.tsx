import type { ReactNode } from 'react';
import { DialogContent } from '@/shared/ui/dialog';

type Content = { children: ReactNode };

export function AdminDrawer({
  title,
  wide,
  children,
}: Content & {
  title: string;
  wide?: boolean;
}) {
  return (
    <DialogContent
      placement="right"
      title={title}
      className={wide ? 'sm:w-[min(44rem,95vw)] sm:max-w-none' : undefined}
    >
      {children}
    </DialogContent>
  );
}

export function DrawerBody({ children }: Content) {
  return (
    <div className="min-h-24 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 text-sm leading-relaxed [overflow-wrap:anywhere] sm:px-7">
      {children}
    </div>
  );
}

export function DrawerActions({ children }: Content) {
  return (
    <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm sm:px-7">
      {children}
    </footer>
  );
}
