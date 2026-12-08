'use client';

import { createContext } from 'react';

export type ModalCoordinator = {
  enter: () => () => void;
};

// Диалоги приостанавливают уведомления, не завися от внутренностей Toast.
export const ModalContext = createContext<ModalCoordinator | null>(null);
