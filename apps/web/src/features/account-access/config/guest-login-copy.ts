import type { Catalog } from '@/shared/lib/i18n';

export const welcomeGiftCopy = {
  gift: [
    '10 глав бесплатно',
    '10 free chapters',
    '10 capítulos gratis',
    '10 capítulos grátis',
  ],
  first: [
    'Начислим при первом входе.',
    'Added when you first sign in.',
    'Los recibirás al iniciar sesión por primera vez.',
    'Você ganha no primeiro acesso.',
  ],
} as const satisfies Catalog;

export const guestLoginCopy = {
  ...welcomeGiftCopy,
  save: [
    'Сохранение в аккаунте',
    'Saved to your account',
    'Guardado en tu cuenta',
    'Salvo na sua conta',
  ],
  drafts: [
    'Возвращайся к черновику с любого устройства.',
    'Return to your draft on any device.',
    'Retoma tu borrador desde cualquier dispositivo.',
    'Retome o rascunho em qualquer dispositivo.',
  ],
  continue: [
    'Продолжение истории',
    'Keep writing',
    'Continúa la historia',
    'Continue a história',
  ],
  chapters: [
    'Добавляй главы или переписывай последнюю.',
    'Add chapters or rewrite the latest one.',
    'Añade capítulos o reescribe el último.',
    'Adicione capítulos ou reescreva o último.',
  ],
  login: ['Войти', 'Sign in', 'Iniciar sesión', 'Entrar'],
  offline: [
    'Вход временно недоступен.',
    'Sign-in is temporarily unavailable.',
    'Inicio de sesión no disponible.',
    'Login indisponível no momento.',
  ],
  notNow: ['Не сейчас', 'Not now', 'Ahora no', 'Agora não'],
} as const satisfies Catalog;
