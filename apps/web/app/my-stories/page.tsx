import { notFound } from 'next/navigation';
import { demosEnabled } from '@/shared/config';

import { MyStoriesLayout } from '@/_app/layouts';
import { PreviewMyStoriesPage } from '@/_pages/create-story';
import { MyStoriesPage } from '@/_pages/my-stories';

import { localizedMetadata } from '@/_app/layouts/index.server';

export const generateMetadata = localizedMetadata('myStories');

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string | string[] }>;
}) {
  const { preview } = await searchParams;
  if (preview === '1') {
    if (!demosEnabled()) notFound();
    return (
      <MyStoriesLayout preview>
        <PreviewMyStoriesPage />
      </MyStoriesLayout>
    );
  }
  return (
    <MyStoriesLayout>
      <MyStoriesPage />
    </MyStoriesLayout>
  );
}
