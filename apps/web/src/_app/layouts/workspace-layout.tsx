import type { ReactNode } from 'react';

import { SiteFooter } from '@/widgets/site-footer';
import { NavigationGuardProvider } from '@/shared/lib/navigation-guard';
import { WorkspaceHeader } from './workspace-header';

function WorkspaceLayout({
  children,
  preview = false,
}: {
  children: ReactNode;
  preview?: boolean;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface has-[nav.fixed]:pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <WorkspaceHeader preview={preview} />
      {children}
      <SiteFooter />
    </div>
  );
}

export function HomeLayout({
  children,
  preview = false,
}: {
  children: ReactNode;
  preview?: boolean;
}) {
  return <WorkspaceLayout preview={preview}>{children}</WorkspaceLayout>;
}

export function MyStoriesLayout({
  children,
  preview = false,
}: {
  children: ReactNode;
  preview?: boolean;
}) {
  return <WorkspaceLayout preview={preview}>{children}</WorkspaceLayout>;
}

export function LibraryLayout({ children }: { children: ReactNode }) {
  return <WorkspaceLayout>{children}</WorkspaceLayout>;
}

export function ReaderLayout({
  children,
  preview = false,
}: {
  children: ReactNode;
  preview?: boolean;
}) {
  return <WorkspaceLayout preview={preview}>{children}</WorkspaceLayout>;
}

export function StoryFormLayout({
  children,
  preview = false,
}: {
  children: ReactNode;
  preview?: boolean;
}) {
  return (
    <NavigationGuardProvider>
      <WorkspaceLayout preview={preview}>{children}</WorkspaceLayout>
    </NavigationGuardProvider>
  );
}
