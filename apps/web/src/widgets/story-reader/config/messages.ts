import type { Catalog } from '@/shared/lib/i18n';
export const readerCopy = {
  progress: [
    'Прогресс чтения главы',
    'Chapter reading progress',
    'Progreso de lectura del capítulo',
    'Progresso de leitura do capítulo',
  ],
  empty: [
    'Пока нет глав',
    'No chapters yet',
    'Aún no hay capítulos',
    'Ainda não há capítulos',
  ],
  emptyHint: [
    'Пока можно познакомиться с миром и персонажами или выбрать другую историю в библиотеке.',
    'Explore the world and characters for now. Choose another story in the library to read.',
    'Por ahora puedes conocer el mundo y los personajes. Elige otra historia de la biblioteca para leer.',
    'Por enquanto, conheça o mundo e os personagens. Escolha outra história na biblioteca para ler.',
  ],
  chapterPosition: [
    'Глава {current, number} / {total, number}',
    'Chapter {current, number} / {total, number}',
    'Capítulo {current, number} / {total, number}',
    'Capítulo {current, number} / {total, number}',
  ],
} satisfies Catalog;
