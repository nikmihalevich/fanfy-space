import type { Catalog } from '@/shared/lib/i18n';

export const myStoriesCopy = {
  previewHint: [
    'Проверяем авторский путь без API: личный список → создание → главы → возвращение к истории.',
    'Try the author flow without an API: my stories → create → chapters → resume.',
    'Prueba el flujo sin API: mis historias → crear → capítulos → retomar.',
    'Teste o fluxo sem API: minhas histórias → criar → capítulos → retomar.',
  ],
  previewLink: [
    'Открыть демонстрацию «Моих историй»',
    'Open “My stories” demo',
    'Abrir demo de «Mis historias»',
    'Abrir demonstração de “Minhas histórias”',
  ],
  savedStories: [
    'Сохранённые истории',
    'Saved stories',
    'Historias guardadas',
    'Histórias salvas',
  ],
  found: [
    'Найдено: {count, number}',
    'Found: {count, number}',
    'Resultados: {count, number}',
    'Resultados: {count, number}',
  ],
  refresh: [
    'Обновить список',
    'Refresh list',
    'Actualizar lista',
    'Atualizar lista',
  ],
  loading: [
    'Загружаем ваши истории…',
    'Loading your stories…',
    'Cargando tus historias…',
    'Carregando suas histórias…',
  ],
  empty: [
    'Здесь пока нет историй',
    'You have no saved stories yet',
    'Aún no tienes historias guardadas',
    'Você ainda não tem histórias salvas',
  ],
  emptyHint: [
    'Здесь появятся книги с первой главой. Черновик сохранится в аккаунте.',
    'Your book appears after its first chapter succeeds. Unfinished forms are saved in your account.',
    'Tu libro aparecerá tras crear el primer capítulo. Los formularios incompletos se guardan en tu cuenta.',
    'Seu livro aparece após o primeiro capítulo. Formulários incompletos são salvos na sua conta.',
  ],
  session: [
    'Нужна действующая сессия',
    'An active session is required',
    'Se necesita una sesión activa',
    'É necessária uma sessão ativa',
  ],
  sessionHint: [
    'Войди в тот же аккаунт, чтобы увидеть свои истории.',
    'Your stories are available only to your account. Sign back into the same account and check again.',
    'Solo tu cuenta puede acceder a tus historias. Vuelve a iniciar sesión con la misma cuenta y comprueba de nuevo.',
    'Só sua conta pode acessar suas histórias. Entre novamente na mesma conta e verifique outra vez.',
  ],
  checkSession: [
    'Проверить сессию',
    'Check session',
    'Comprobar sesión',
    'Verificar sessão',
  ],
  error: [
    'Не удалось загрузить истории',
    'Could not load stories',
    'No se pudieron cargar las historias',
    'Não foi possível carregar as histórias',
  ],
  errorHint: [
    'Проверь соединение и попробуй ещё раз. Твои истории сохранены.',
    'Check your connection and try again. Your saved stories remain on the server.',
    'Revisa la conexión e inténtalo de nuevo. Tus historias siguen en el servidor.',
    'Verifique a conexão e tente novamente. Suas histórias continuam no servidor.',
  ],
  errorAlert: [
    'Не удалось загрузить истории. Проверь соединение и попробуй ещё раз.',
    'Could not load stories. Check your connection and try again.',
    'No se pudieron cargar las historias. Revisa la conexión e inténtalo de nuevo.',
    'Não foi possível carregar as histórias. Verifique a conexão e tente novamente.',
  ],
  draft: [
    'Только мне',
    'Unpublished · only you',
    'Sin publicar · solo tú',
    'Não publicada · só você',
  ],
  published: ['Опубликована', 'Published', 'Publicada', 'Publicada'],
  readHint: [
    'Открой историю, чтобы продолжить чтение.',
    'Open the story to continue reading.',
    'Abre la historia para seguir leyendo.',
    'Abra a história para continuar lendo.',
  ],
  noChaptersHint: [
    'Текст глав недоступен.',
    'Chapter text is unavailable.',
    'El texto de los capítulos no está disponible.',
    'O texto dos capítulos está indisponível.',
  ],
  tags: [
    'Теги истории',
    'Story tags',
    'Etiquetas de la historia',
    'Tags da história',
  ],
  moreTags: [
    'Ещё тегов: {count, number}',
    '{count, plural, one {# more tag} other {# more tags}}',
    '{count, plural, one {# etiqueta más} other {# etiquetas más}}',
    '{count, plural, one {Mais # tag} other {Mais # tags}}',
  ],
} satisfies Catalog;
