import type { Catalog } from '@/shared/lib/i18n';
export const editStoryTagsCopy = {
  edit: ['Изменить метки', 'Edit tags', 'Editar etiquetas', 'Editar tags'],
  save: ['Сохранить метки', 'Save tags', 'Guardar etiquetas', 'Salvar tags'],
  cancel: ['Отмена', 'Cancel', 'Cancelar', 'Cancelar'],
  pending: ['На рассмотрении', 'Pending review', 'En revisión', 'Em análise'],
  saving: ['Сохраняем…', 'Saving…', 'Guardando…', 'Salvando…'],
  saved: [
    'Метки сохранены.',
    'Tags saved.',
    'Etiquetas guardadas.',
    'Tags salvas.',
  ],
  conflict: [
    'Метки изменились. Загрузите текущие метки вместо своих правок.',
    'Tags changed. Load current tags instead of your edits.',
    'Las etiquetas cambiaron. Carga las actuales en lugar de tus cambios.',
    'As tags mudaram. Carregue as atuais no lugar das suas alterações.',
  ],
  reload: [
    'Загрузить текущие метки',
    'Load current tags',
    'Cargar etiquetas actuales',
    'Carregar tags atuais',
  ],
  failed: [
    'Не удалось сохранить. Проверьте выбранные метки и доступ к книге.',
    'Unable to save. Check the selected tags and book access.',
    'No se pudo guardar. Revisa las etiquetas y el acceso al libro.',
    'Não foi possível salvar. Verifique as tags e o acesso ao livro.',
  ],
  uncertain: [
    'Сохранение не подтверждено. Повторите тот же запрос.',
    'Save not confirmed. Retry the same request.',
    'Guardado sin confirmar. Reintenta la misma solicitud.',
    'Salvamento não confirmado. Repita a mesma solicitação.',
  ],
  retry: [
    'Повторить сохранение',
    'Retry save',
    'Reintentar guardado',
    'Tentar salvar novamente',
  ],
} satisfies Catalog;
