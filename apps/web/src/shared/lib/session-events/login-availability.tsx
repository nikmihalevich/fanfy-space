'use client';
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

const LoginAvailability = createContext(false);
const GoogleAvailability = createContext(false);
export function LoginAvailabilityProvider({
  enabled,
  google = false,
  children,
}: {
  enabled: boolean;
  google?: boolean;
  children: ReactNode;
}) {
  return (
    <GoogleAvailability value={google}>
      <LoginAvailability value={enabled && !google}>
        {children}
      </LoginAvailability>
    </GoogleAvailability>
  );
}
export const useGoogleLoginAvailable = () => useContext(GoogleAvailability);
export const useLocalLoginAvailable = () => useContext(LoginAvailability);
