import { aiAudience } from '@fanfy/api-contracts/admin';
import { AuthoringError } from '../authoring/authoring-error.js';
import { lock, type Tx } from './calls.js';

export async function audience(tx: Tx) {
  const row = await tx.aiWork.findUnique({ where: { id: 'audience' } });
  return aiAudience.parse(row?.content ?? 'owners');
}

export async function restricted(tx: Tx, accountId: string) {
  const mode = await audience(tx);
  if (mode === 'all') return false;
  const access = await tx.accountAccess.findUnique({ where: { accountId } });
  return access?.role !== 'owner' && !(mode === 'selected' && access?.aiTester);
}

// Аккаунт уже заблокирован. Сериализуем принятие заказа со сменой режима
// и активацией, чтобы отказ никогда не превращался в подготовленный ответ.
export async function admitGeneration(tx: Tx, accountId: string) {
  await lock(tx);
  if (!(await tx.aiWork.count({ where: { id: 'activation' } }))) return false;
  if (await restricted(tx, accountId))
    throw new AuthoringError('AI_RESTRICTED', 403);
  return true;
}
