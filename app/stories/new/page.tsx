import { notFound } from 'next/navigation';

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
    if (process.env.NODE_ENV !== 'development') notFound();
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
