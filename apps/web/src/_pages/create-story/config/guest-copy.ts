import type { Catalog } from '@/shared/lib/i18n';

export const guestCopy = {
  form: [
    'Создание первой главы',
    'Create first chapter',
    'Crear primer capítulo',
    'Criar primeiro capítulo',
  ],
  title: [
    'Войди, чтобы создать главу',
    'Sign in to create a chapter',
    'Inicia sesión para crear un capítulo',
    'Entre para criar um capítulo',
  ],
  failed: [
    'Не удалось сохранить текст. Скопируй его перед входом.',
    'Could not save your text. Copy it before signing in.',
    'No se pudo guardar el texto. Cópialo antes de iniciar sesión.',
    'Não foi possível salvar o texto. Copie antes de entrar.',
  ],
  restore: [
    'Перенести текст из гостевой формы в аккаунт?',
    'Import your guest draft into your account?',
    '¿Importar el borrador de invitado a tu cuenta?',
    'Importar o rascunho de visitante para a sua conta?',
  ],
  replace: [
    'Гостевой текст заменит текущий черновик.',
    'Your guest text will replace your current draft.',
    'El texto de invitado reemplazará tu borrador actual.',
    'O texto de visitante substituirá o rascunho atual.',
  ],
  import: [
    'Перенести текст',
    'Import text',
    'Importar texto',
    'Importar texto',
  ],
  discard: [
    'Удалить гостевой текст',
    'Delete guest text',
    'Eliminar texto de invitado',
    'Apagar texto de visitante',
  ],
} as const satisfies Catalog;
