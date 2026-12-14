import type { ReactNode } from 'react';

export function ReadingLayout({
  header,
  contents,
  children,
}: {
  header: ReactNode;
  contents: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-8">
      {header}
      <div className="grid items-start gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
        {contents}
        {children}
      </div>
    </div>
  );
}
