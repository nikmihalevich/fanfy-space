import type { Catalog } from '@/shared/lib/i18n';
export const accessCopy = {
  google: [
    'Войти через Google',
    'Sign in with Google',
    'Iniciar sesión con Google',
    'Entrar com o Google',
  ],
  failed: [
    'Вход через Google не завершён. Попробуйте ещё раз.',
    'Google sign-in did not finish. Try again.',
    'No se completó el inicio de sesión con Google. Inténtalo de nuevo.',
    'O login com o Google não foi concluído. Tente novamente.',
  ],
  checking: [
    'Проверяем доступ…',
    'Checking access…',
    'Comprobando acceso…',
    'Verificando acesso…',
  ],
  title: [
    'Сначала войдите',
    'Sign in first',
    'Primero inicia sesión',
    'Entre primeiro',
  ],
  hint: [
    'Для формы, своих книг и баланса нужен вход. Сохранённые данные останутся в аккаунте.',
    'Sign in to access your form, books and balance. Saved data stays in your account.',
    'Inicia sesión para acceder al formulario, tus libros y saldo. Tus datos se conservan.',
    'Entre para acessar o formulário, seus livros e saldo. Seus dados continuam na conta.',
  ],
  error: [
    'Не удалось проверить доступ',
    'Could not verify access',
    'No se pudo verificar el acceso',
    'Não foi possível verificar o acesso',
  ],
  errorHint: [
    'Личные данные скрыты. Проверьте соединение и попробуйте ещё раз.',
    'Private data is hidden. Check your connection and try again.',
    'Los datos privados están ocultos. Comprueba la conexión e inténtalo de nuevo.',
    'Os dados privados estão ocultos. Verifique a conexão e tente novamente.',
  ],
  login: ['Локальный вход', 'Local sign-in', 'Acceso local', 'Acesso local'],
  retry: [
    'Проверить доступ',
    'Check access',
    'Comprobar acceso',
    'Verificar acesso',
  ],
} satisfies Catalog;
