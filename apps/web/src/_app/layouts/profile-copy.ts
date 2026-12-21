import type { Catalog } from '@/shared/lib/i18n';

export const profileCopy = {
  open: ['Открыть профиль', 'Open profile', 'Abrir perfil', 'Abrir perfil'],
  title: ['Профиль', 'Profile', 'Perfil', 'Perfil'],
  guest: [
    'Вы ещё не вошли',
    'You are not signed in',
    'No has iniciado sesión',
    'Você não entrou',
  ],
  invitation: [
    'Войдите, чтобы сохранять истории в своём аккаунте.',
    'Sign in to save stories to your account.',
    'Inicia sesión para guardar historias en tu cuenta.',
    'Entre para salvar histórias na sua conta.',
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
    'Проверяем сессию…',
    'Checking session…',
    'Comprobando sesión…',
    'Verificando sessão…',
  ],
  account: ['Аккаунт Fanfy', 'Fanfy account', 'Cuenta Fanfy', 'Conta Fanfy'],
  reserved: ['В резерве', 'Reserved', 'Reservados', 'Reservados'],
  checkError: [
    'Не удалось проверить сессию и баланс.',
    'Could not verify session and balance.',
    'No se pudo comprobar la sesión y el saldo.',
    'Não foi possível verificar a sessão e o saldo.',
  ],
  loginUnavailable: [
    'Вход пока не подключён в этом окружении.',
    'Sign-in is not connected in this environment yet.',
    'El acceso aún no está conectado en este entorno.',
    'O login ainda não está conectado neste ambiente.',
  ],
  logoutError: [
    'Выход не подтверждён. Проверьте сессию перед следующим действием.',
    'Sign-out is unconfirmed. Verify the session before your next action.',
    'No se confirmó la salida. Comprueba la sesión antes de continuar.',
    'A saída não foi confirmada. Verifique a sessão antes de continuar.',
  ],
} satisfies Catalog;
