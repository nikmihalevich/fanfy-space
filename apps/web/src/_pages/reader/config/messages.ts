import type { Catalog } from '@/shared/lib/i18n';

export const readerCopy = {
  loading: [
    'Загружаем историю…',
    'Loading story…',
    'Cargando historia…',
    'Carregando história…',
  ],
  empty: [
    'Пока нет глав',
    'No chapters yet',
    'Aún no hay capítulos',
    'Ainda não há capítulos',
  ],
  emptyHint: [
    'Пока можно познакомиться с миром и персонажами. Для чтения выберите другую историю в библиотеке.',
    'Explore the world and characters for now. Choose another story in the library to read.',
    'Por ahora puedes conocer el mundo y los personajes. Elige otra historia de la biblioteca para leer.',
    'Por enquanto, conheça o mundo e os personagens. Escolha outra história na biblioteca para ler.',
  ],
  unavailable: [
    'История недоступна',
    'Story unavailable',
    'Historia no disponible',
    'História indisponível',
  ],
  unavailableHint: [
    'Она не существует или недоступна для текущей сессии. Личные истории доступны только владельцу.',
    'It does not exist or is unavailable to this session. Private stories are only available to their owner.',
    'No existe o no está disponible para esta sesión. Las historias privadas solo están disponibles para su propietario.',
    'Ela não existe ou está indisponível para esta sessão. Histórias privadas só estão disponíveis para o proprietário.',
  ],
  error: [
    'Не удалось загрузить историю',
    'Could not load story',
    'No se pudo cargar la historia',
    'Não foi possível carregar a história',
  ],
  errorHint: [
    'Проверьте соединение и попробуйте ещё раз. Ссылка на выбранную главу сохранится.',
    'Check your connection and try again. The selected chapter link is kept.',
    'Revisa la conexión e inténtalo de nuevo. El enlace al capítulo seleccionado se conserva.',
    'Verifique a conexão e tente novamente. O link do capítulo selecionado é mantido.',
  ],
  chapterPosition: [
    'Глава {current, number} / {total, number}',
    'Chapter {current, number} / {total, number}',
    'Capítulo {current, number} / {total, number}',
    'Capítulo {current, number} / {total, number}',
  ],
} satisfies Catalog;
