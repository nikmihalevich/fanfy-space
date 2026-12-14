import type { Catalog } from '@/shared/lib/i18n';
export const ownedReaderCopy = {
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
  public: [
    'Книга сохранена с намерением публикации. Публичный каталог и чтение без входа пока не подключены.',
    'The book is saved for publication. The public catalog and anonymous reading are not connected yet.',
    'El libro se guardó para publicación. El catálogo y la lectura sin sesión aún no están conectados.',
    'O livro foi salvo para publicação. O catálogo e a leitura sem login ainda não estão conectados.',
  ],
  private: [
    'Приватная книга. Доступна только вам.',
    'Private book. Only you can access it.',
    'Libro privado. Solo tú puedes acceder.',
    'Livro privado. Só você pode acessar.',
  ],
} satisfies Catalog;
