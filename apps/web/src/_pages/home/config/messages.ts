import type { Catalog } from '@/shared/lib/i18n';
import { appName } from '@/shared/config';

export const homeCopy = {
  title: [
    'Твоя магия фанфиков',
    'Your fanfiction magic',
    'La magia de tus fanfics',
    'A magia das suas fanfics',
  ],
  intro: [
    'Придумай новую главу любимой вселенной или открой для себя истории других авторов.',
    'Imagine a new chapter in your favourite universe or discover stories by other authors.',
    'Imagina un nuevo capítulo de tu universo favorito o descubre historias de otros autores.',
    'Imagine um novo capítulo do seu universo favorito ou descubra histórias de outros autores.',
  ],
  create: [
    'Создать историю',
    'Create story',
    'Crear historia',
    'Criar história',
  ],
  tryDemo: [
    'Попробовать создание в демо',
    'Try creating in the demo',
    'Probar la creación en la demo',
    'Experimentar a criação na demo',
  ],
  read: ['Читать истории', 'Read stories', 'Leer historias', 'Ler histórias'],
  availability: [
    'Приложение ещё в разработке. Новый API историй пока не подключён. Вход и генерация недоступны; авторский сценарий можно проверить в локальном демо.',
    'The app is still in development. The new stories API is not connected yet. Sign-in and generation are unavailable; the author flow can be explored in the local demo.',
    'La aplicación sigue en desarrollo. La nueva API de historias aún no está conectada. El acceso y la generación no están disponibles; puedes probar el flujo de autor en la demo local.',
    'O aplicativo segue em desenvolvimento. A nova API de histórias ainda não está conectada. Login e geração estão indisponíveis; o fluxo de autor pode ser testado na demonstração local.',
  ],
  fandomsTitle: [
    'Найди свою вселенную',
    'Find your universe',
    'Encuentra tu universo',
    'Encontre seu universo',
  ],
  tagsTitle: [
    'Истории по меткам',
    'Stories by tag',
    'Historias por etiquetas',
    'Histórias por marcadores',
  ],
  storiesTitle: ['Что почитать', 'What to read', 'Qué leer', 'O que ler'],
  allStories: [
    'Все истории',
    'All stories',
    'Todas las historias',
    'Todas as histórias',
  ],
  loading: [
    'Загружаем подборки и истории…',
    'Loading collections and stories…',
    'Cargando colecciones e historias…',
    'Carregando coleções e histórias…',
  ],
  catalogError: [
    'Истории пока не загрузились',
    'Stories could not be loaded',
    'No se pudieron cargar las historias',
    'Não foi possível carregar as histórias',
  ],
  catalogErrorHint: [
    'Попробуй ещё раз. Остальная страница доступна — можно перейти к созданию истории.',
    'Try again. The rest of the page is available — you can still open story creation.',
    'Inténtalo de nuevo. El resto de la página está disponible y puedes abrir la creación de historias.',
    'Tente novamente. O restante da página está disponível e você pode abrir a criação de histórias.',
  ],
  empty: [
    'Пока нет публичных историй',
    'No public stories yet',
    'Aún no hay historias públicas',
    'Ainda não há histórias públicas',
  ],
  emptyHint: [
    'Здесь появятся истории для чтения. Твои неопубликованные истории остаются в личном разделе.',
    'Stories to read will appear here. Your unpublished stories stay in your personal section.',
    'Aquí aparecerán historias para leer. Tus historias sin publicar quedan en tu sección personal.',
    'As histórias para ler aparecerão aqui. Suas histórias não publicadas ficam na seção pessoal.',
  ],
  noExcerpt: [
    'Открой историю, чтобы посмотреть подробности.',
    'Open the story to see the details.',
    'Abre la historia para ver los detalles.',
    'Abra a história para ver os detalhes.',
  ],
  stepsTitle: [
    'Первая глава начинается с идеи',
    'The first chapter starts with an idea',
    'El primer capítulo empieza con una idea',
    'O primeiro capítulo começa com uma ideia',
  ],
  stepsHint: [
    `От завязки до продолжения — познакомься с авторским сценарием ${appName}. Интеграция ИИ ещё впереди.`,
    `From the opening idea to the next chapter — explore the ${appName} writing flow. AI integration is still to come.`,
    `De la idea al siguiente capítulo: descubre cómo escribir en ${appName}. La integración con IA llegará más adelante.`,
    `Da ideia ao próximo capítulo: conheça o fluxo de criação do ${appName}. A integração com IA virá depois.`,
  ],
  ideaTitle: [
    'Придумай завязку',
    'Imagine the premise',
    'Imagina el inicio',
    'Imagine o começo',
  ],
  ideaHint: [
    'Выбери любимую вселенную или создай свой мир. Дай истории название и задай направление.',
    'Choose a favourite universe or create your own world. Give your story a title and a direction.',
    'Elige tu universo favorito o crea tu propio mundo. Ponle un título a la historia y define su rumbo.',
    'Escolha seu universo favorito ou crie seu próprio mundo. Dê um título à história e defina o rumo.',
  ],
  charactersTitle: [
    'Познакомь с героями',
    'Introduce the characters',
    'Presenta a los personajes',
    'Apresente os personagens',
  ],
  charactersHint: [
    'Опиши персонажей, их отношения и важные детали. Добавь метки и пожелания к первой главе.',
    'Describe the characters, their relationships and important details. Add tags and first chapter instructions.',
    'Describe a los personajes, sus relaciones y los detalles importantes. Añade etiquetas e indicaciones para el primer capítulo.',
    'Descreva os personagens, suas relações e os detalhes importantes. Adicione marcadores e instruções para o primeiro capítulo.',
  ],
  chapterTitle: [
    'Развивай историю',
    'Shape the story',
    'Desarrolla la historia',
    'Desenvolva a história',
  ],
  chapterHint: [
    'В демосценарии можно прочитать подготовленную главу, попробовать продолжение и выбрать вариант переписывания.',
    'In the demo, read a prepared chapter, try a continuation and choose a rewritten version.',
    'En la demo puedes leer un capítulo preparado, probar una continuación y elegir una versión reescrita.',
    'Na demo você pode ler um capítulo preparado, experimentar uma continuação e escolher uma versão reescrita.',
  ],
} satisfies Catalog;
