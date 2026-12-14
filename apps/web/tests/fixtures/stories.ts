import type { Story, StorySummary } from '../../src/shared/api';

export const story: Story = {
  id: 1,
  revision: 0,
  title: 'Маяк в тумане',
  fandom: 'Остров',
  language: 'ru',
  world: 'Остров и море',
  characters: [{ name: 'Мира', description: 'Смотрительница' }],
  tags: ['тайна'],
  favorite: false,
  chapters: [
    {
      id: 8,
      revision: 0,
      title: 'Письмо',
      body: 'Первая строка.\n\nВторой абзац.',
    },
    { id: 21, revision: 0, title: 'Огонь', body: 'Свет за горизонтом.' },
  ],
};

export const summaries: StorySummary[] = [
  { ...story, chapterCount: 2, excerpt: 'Первая строка.' },
  {
    id: 2,
    revision: 0,
    title: 'Winter letters',
    fandom: 'Город',
    language: 'en',
    world: '',
    characters: [],
    tags: ['письма'],
    favorite: false,
    chapterCount: 0,
    excerpt: '',
  },
];
