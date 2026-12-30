import type { Catalog } from '@/shared/lib/i18n';

export const profileCopy = {
  open: ['Открыть профиль', 'Open profile', 'Abrir perfil', 'Abrir perfil'],
  title: ['Профиль', 'Profile', 'Perfil', 'Perfil'],
  guest: ['Гость', 'Guest', 'Invitado', 'Visitante'],
  gift: [
    '10 глав бесплатно',
    '10 free chapters',
    '10 capítulos gratis',
    '10 capítulos grátis',
  ],
  invitation: [
    'Начислим при первом входе. Твои истории сохранятся в аккаунте.',
    'You’ll get them when you first sign in. Your stories are saved in your account.',
    'Los recibirás al iniciar sesión por primera vez. Tus historias se guardan en tu cuenta.',
    'Você ganha os capítulos no primeiro acesso. Suas histórias ficam salvas na sua conta.',
  ],
  signIn: ['Войти', 'Sign in', 'Iniciar sesión', 'Entrar'],
  adminPanel: [
    'Админ-панель',
    'Admin panel',
    'Panel de administración',
    'Painel administrativo',
  ],
  signOut: ['Выйти', 'Sign out', 'Cerrar sesión', 'Sair'],
  remaining: [
    'Осталось глав',
    'Chapters remaining',
    'Capítulos restantes',
    'Capítulos restantes',
  ],
  checking: [
    'Проверяем вход…',
    'Checking session…',
    'Comprobando sesión…',
    'Verificando sessão…',
  ],
  account: ['Аккаунт Fanfy', 'Fanfy account', 'Cuenta Fanfy', 'Conta Fanfy'],
  reserved: ['В резерве', 'Reserved', 'Reservados', 'Reservados'],
  checkError: [
    'Не удалось проверить вход и загрузить баланс.',
    'Could not verify session and balance.',
    'No se pudo comprobar la sesión y el saldo.',
    'Não foi possível verificar a sessão e o saldo.',
  ],
  loginUnavailable: [
    'Сейчас войти в аккаунт нельзя.',
    'Sign-in is not connected in this environment yet.',
    'El acceso aún no está conectado en este entorno.',
    'O login ainda não está conectado neste ambiente.',
  ],
  logoutError: [
    'Не удалось подтвердить выход. Обнови страницу и проверь, удалось ли выйти из аккаунта.',
    'Sign-out is unconfirmed. Verify the session before your next action.',
    'No se confirmó la salida. Comprueba la sesión antes de continuar.',
    'A saída não foi confirmada. Verifique a sessão antes de continuar.',
  ],
} satisfies Catalog;
