import 'server-only';
import { authoringProxy } from '@/shared/api/index.server';
import { readAuthoringConfiguration } from './authoring-configuration';

export function authoringBridge(
  request: Request,
  context: { params: Promise<{ action: string }> },
) {
  return authoringProxy(request, context, readAuthoringConfiguration());
}
