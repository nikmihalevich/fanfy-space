'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

type NavigateEvent = { preventDefault: () => void };
type Guard = () => boolean;

const NavigationContext = createContext<{
  register: (guard: Guard) => () => void;
  navigate: (event: NavigateEvent) => void;
} | null>(null);

export function NavigationGuardProvider({ children }: { children: ReactNode }) {
  const [coordinator] = useState(() => {
    const guards = new Set<Guard>();
    return {
      register(guard: Guard) {
        guards.add(guard);
        return () => {
          guards.delete(guard);
        };
      },
      navigate(event: NavigateEvent) {
        for (const guard of guards) {
          if (!guard()) {
            event.preventDefault();
            break;
          }
        }
      },
    };
  });
  return (
    <NavigationContext.Provider value={coordinator}>
      {children}
    </NavigationContext.Provider>
  );
}

export function useNavigationBlocker(blocked: boolean, message: string) {
  const coordinator = useContext(NavigationContext);
  useEffect(() => {
    if (blocked && coordinator)
      return coordinator.register(() => window.confirm(message));
  }, [blocked, message, coordinator]);
}

export function useNavigationGuard() {
  const coordinator = useContext(NavigationContext);
  return (event: NavigateEvent) => coordinator?.navigate(event);
}
