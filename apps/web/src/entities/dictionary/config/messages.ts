import type { Catalog } from '@/shared/lib/i18n';
export const dictionaryCopy = {
  loading: ['Ищем…', 'Searching…', 'Buscando…', 'Buscando…'],
  failed: [
    'Подсказки недоступны.',
    'Suggestions unavailable.',
    'Sugerencias no disponibles.',
    'Sugestões indisponíveis.',
  ],
  retry: [
    'Повторить поиск',
    'Retry search',
    'Reintentar búsqueda',
    'Tentar novamente',
  ],
  empty: ['Совпадений нет', 'No matches', 'Sin resultados', 'Nenhum resultado'],
  suggest: [
    'Предложить метку',
    'Suggest tag',
    'Proponer etiqueta',
    'Sugerir tag',
  ],
  proposed: [
    'Метка предложена',
    'Tag proposed',
    'Etiqueta propuesta',
    'Tag sugerida',
  ],
  choose: [
    'Выбери метку из списка или предложи новую.',
    'Select a tag or suggest a new one.',
    'Elige una etiqueta o propón una nueva.',
    'Escolha uma tag ou sugira uma nova.',
  ],
  tag: ['Метка {number}', 'Tag {number}', 'Etiqueta {number}', 'Tag {number}'],
  remove: [
    'Убрать метку {number}',
    'Remove tag {number}',
    'Quitar etiqueta {number}',
    'Remover tag {number}',
  ],
  add: ['Добавить метку', 'Add tag', 'Añadir etiqueta', 'Adicionar tag'],
} satisfies Catalog;
