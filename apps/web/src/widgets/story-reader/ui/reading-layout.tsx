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
    <div className="space-y-3">
      {header}
      <div className="grid items-start gap-3 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-6">
        {contents}
        {children}
      </div>
    </div>
  );
}
