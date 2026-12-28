import { useCallback, useState } from 'react';
import { purchaseHistory } from '@fanfy/api-contracts/admin';
import type { AuthenticatedSession } from '@fanfy/api-contracts/session';
import { authoringRequest } from '@/shared/api';
import { usePrivateResource } from '@/shared/lib/private-resource';

export function useHistory() {
  const [pages, setPages] = useState<{ account: string; cursors: string[] }>({
    account: '',
    cursors: [],
  });
  const load = useCallback(
    async (signal: AbortSignal, session: AuthenticatedSession) => {
      const account = session.account.id;
      const cursors = account === pages.account ? pages.cursors : [];
      const cursor = cursors.at(-1);
      const data = await authoringRequest(
        `orders/${cursor ? '?cursor=' + cursor : ''}`,
        purchaseHistory,
        { signal },
      );
      if (data.accountId !== account) throw new Error('Сессия изменилась.');
      return { ...data, cursors };
    },
    [pages],
  );
  const resource = usePrivateResource(load);
  return {
    ...resource,
    changePage: (account: string, cursors: string[]) =>
      setPages({ account, cursors }),
  };
}
