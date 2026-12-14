'use client';
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

const LoginAvailability = createContext(false);
export function LoginAvailabilityProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  return <LoginAvailability value={enabled}>{children}</LoginAvailability>;
}
export const useLocalLoginAvailable = () => useContext(LoginAvailability);
