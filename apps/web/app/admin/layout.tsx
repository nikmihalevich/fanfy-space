import type { ReactNode } from 'react';
import { ConsolePage } from '@/_pages/admin';

export const metadata = {
  title: 'Администрирование',
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <ConsolePage />
      {children}
    </>
  );
}
