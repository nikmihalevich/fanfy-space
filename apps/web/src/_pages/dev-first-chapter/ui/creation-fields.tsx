import type { ComponentProps } from 'react';
import {
  CreationFields as ProductCreationFields,
  CreationPublication,
} from '@/features/creation-workspace';

export function CreationFields(
  props: ComponentProps<typeof ProductCreationFields> & {
    canCreatePrivateStories: boolean;
  },
) {
  return (
    <>
      <ProductCreationFields {...props} />
      <CreationPublication {...props} />
    </>
  );
}
