import type { ReactNode } from 'react';

export function PreviewSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="flex min-w-0 scroll-mt-6 flex-col gap-6 rounded-[var(--radius-lg)] border border-border bg-background p-5 sm:p-8"
    >
      <header className="flex flex-col gap-2">
        <h2 id={`${id}-heading`} className="text-xl font-medium tracking-tight">
          {title}
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
      </header>
      {children}
    </section>
  );
}
