'use client';
import { useSearchParams } from 'next/navigation';
import { OwnedReader } from './owned-reader';
import { CreationReaderPending } from './creation-reader-pending';
import { OwnedReaderFrame } from './owned-reader-frame';

export function CreationReaderLoading() {
  return (
    <OwnedReaderFrame>
      <CreationReaderPending />
    </OwnedReaderFrame>
  );
}

export function CreationReaderPage() {
  const params = useSearchParams();
  const id = params.get('operation') ?? '';
  return <OwnedReader key={id} operationId={id} />;
}
