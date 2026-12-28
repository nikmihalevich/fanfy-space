import { createContext, useContext, useLayoutEffect } from 'react';

export const SalesDraft = createContext<((dirty: boolean) => void) | null>(
  null,
);
export function useSalesDraft(dirty: boolean) {
  const report = useContext(SalesDraft);
  useLayoutEffect(() => {
    if (!dirty || !report) return;
    report(true);
    return () => report(false);
  }, [dirty, report]);
}
export const discard = 'Несохранённые изменения будут потеряны. Продолжить?';
