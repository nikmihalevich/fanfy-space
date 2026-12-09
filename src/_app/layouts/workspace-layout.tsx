import type { ReactNode } from 'react';

import { SiteFooter } from '@/widgets/site-footer';
import { NavigationGuardProvider } from '@/shared/lib/navigation-guard';
import { WorkspaceHeader } from './workspace-header';

function WorkspaceLayout({
  children,
  section,
  preview = false,
}: {
  children: ReactNode;
  section: '/my-stories/' | '/library/' | null;
  preview?: boolean;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <WorkspaceHeader section={section} preview={preview} />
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
  return (
    <WorkspaceLayout section={null} preview={preview}>
      {children}
    </WorkspaceLayout>
  );
}

export function MyStoriesLayout({
  children,
  preview = false,
}: {
  children: ReactNode;
  preview?: boolean;
}) {
  return (
    <WorkspaceLayout section="/my-stories/" preview={preview}>
      {children}
    </WorkspaceLayout>
  );
}

export function LibraryLayout({ children }: { children: ReactNode }) {
  return <WorkspaceLayout section="/library/">{children}</WorkspaceLayout>;
}

export function ReaderLayout({
  children,
  preview = false,
}: {
  children: ReactNode;
  preview?: boolean;
}) {
  return (
    <WorkspaceLayout section={null} preview={preview}>
      {children}
    </WorkspaceLayout>
  );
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
      <WorkspaceLayout section={null} preview={preview}>
        {children}
      </WorkspaceLayout>
    </NavigationGuardProvider>
  );
}
