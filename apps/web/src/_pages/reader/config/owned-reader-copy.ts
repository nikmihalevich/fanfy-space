import type { Catalog } from '@/shared/lib/i18n';
export const ownedReaderCopy = {
  refused: [
    'Модель отклонила запрос. Пересмотрите анкету. Глава не списана.',
    'The model declined. Review the story form. No chapter charged.',
    'El modelo rechazó la solicitud. Revisa el formulario de la historia. Sin cargo.',
    'O modelo recusou o pedido. Revise o formulário da história. Sem cobrança.',
  ],
  loading: [
    'Загружаем состояние главы…',
    'Loading chapter status…',
    'Cargando el estado del capítulo…',
    'Carregando o estado do capítulo…',
  ],
  chapter: [
    'Первая глава',
    'First chapter',
    'Primer capítulo',
    'Primeiro capítulo',
  ],
  preparing: [
    'Создаём первую главу',
    'Preparing your first chapter',
    'Preparando el primer capítulo',
    'Preparando o primeiro capítulo',
  ],
  queued: [
    'Заявка принята и ожидает обработки.',
    'Your request is accepted and queued.',
    'La solicitud se ha aceptado y está en cola.',
    'Sua solicitação foi aceita e está na fila.',
  ],
  running: [
    'Глава готовится. Текст появится здесь автоматически.',
    'Your chapter is being prepared. It will appear here automatically.',
    'El capítulo se está preparando. Aparecerá aquí automáticamente.',
    'O capítulo está sendo preparado. Ele aparecerá aqui automaticamente.',
  ],
  leave: [
    'Можно закрыть вкладку или перейти к другим книгам. Вернуться к этой операции можно из «Моих историй». Одна глава баланса в резерве.',
    'You can close this tab or browse other books. Return from My stories. One balance chapter is reserved.',
    'Puedes cerrar la pestaña o leer otros libros. Vuelve desde Mis historias. Hay un capítulo de saldo reservado.',
    'Você pode fechar a aba ou ler outros livros. Volte por Minhas histórias. Um capítulo do saldo está reservado.',
  ],
  refresh: [
    'Проверить состояние',
    'Check status',
    'Comprobar estado',
    'Verificar estado',
  ],
  failed: [
    'Не удалось создать первую главу',
    'Could not create the first chapter',
    'No se pudo crear el primer capítulo',
    'Não foi possível criar o primeiro capítulo',
  ],
  failedHint: [
    'Глава баланса не потрачена, резерв возвращён. Ваш ввод сохранён. Вернитесь к форме, чтобы исправить её или явно повторить попытку.',
    'No chapter was spent; the reservation was released. Your input is saved. Return to the form to edit or explicitly try again.',
    'No se gastó saldo; la reserva se devolvió. Tus datos están guardados. Vuelve al formulario para editar o reintentar.',
    'Nenhum capítulo foi gasto; a reserva foi devolvida. Seus dados estão salvos. Volte ao formulário para editar ou tentar novamente.',
  ],
  returnForm: [
    'Вернуться к форме',
    'Return to form',
    'Volver al formulario',
    'Voltar ao formulário',
  ],
} satisfies Catalog;
