import { notFound } from 'next/navigation';
import { demosEnabled } from '@/shared/config';

import { StoryFormLayout } from '@/_app/layouts';
import { CreateStoryPage, PreviewCreationPage } from '@/_pages/create-story';

import { localizedMetadata } from '@/_app/layouts/index.server';

export const generateMetadata = localizedMetadata('create');

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string | string[] }>;
}) {
  const { preview } = await searchParams;
  if (preview === '1') {
    if (!demosEnabled()) notFound();
    return (
      <StoryFormLayout preview>
        <PreviewCreationPage />
      </StoryFormLayout>
    );
  }
  return (
    <StoryFormLayout>
      <CreateStoryPage />
    </StoryFormLayout>
  );
}
