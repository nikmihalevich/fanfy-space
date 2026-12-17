import 'server-only';
import { authoringProxy } from '@/shared/api/index.server';
import { readFirstChapterConfiguration } from '../config/dev-configuration';

export async function firstChapterBridge(
  request: Request,
  context: { params: Promise<{ action: string }> },
) {
  const { action } = await context.params;
  // Проверочный мост сохраняет прежний узкий набор возможностей.
  return authoringProxy(
    request,
    context,
    ['stories', 'balance', 'logout'].includes(action)
      ? null
      : readFirstChapterConfiguration(),
  );
}
