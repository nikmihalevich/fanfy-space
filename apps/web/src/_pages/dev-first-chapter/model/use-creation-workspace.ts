import { useCreationWorkspace as useProductWorkspace } from '@/features/creation-workspace';
import type { CreationInput } from '@fanfy/api-contracts/authoring';
import { creationRequest } from '../api/creation-client';

export function useCreationWorkspace(locale: CreationInput['language']) {
  return useProductWorkspace(locale, creationRequest, 'show-story');
}
