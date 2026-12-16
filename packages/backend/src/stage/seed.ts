import { randomUUID } from 'node:crypto';
import {
  emptyCreationInput,
  readyCreationInputSchema,
} from '@fanfy/api-contracts/authoring';
import { changeRole } from '../admin/change-role.js';
import { grantChapters } from '../authoring/authoring-service.js';
import { preparedFirstChapter } from '../dev-authoring/index.js';
import { classifyNewStory } from '../dictionary/classify.js';
import { exactKey } from '../dictionary/matching.js';
import type { Prisma } from '../generated/prisma/client.js';

export const profiles = ['admin', 'user', 'private', 'empty'] as const;
const settings = [
  [
    'ru',
    'Маяк',
    'Карта',
    'Письма',
    'Башня',
    'На рассвете море вернуло пропавший корабль. В его журнале последняя запись была сделана завтра.',
  ],
  [
    'en',
    'The lighthouse',
    'The map',
    'Letters',
    'The tower',
    'At dawn the missing ship returned. Its log ended with a message from tomorrow.',
  ],
  [
    'es',
    'El faro',
    'El mapa',
    'Cartas',
    'La torre',
    'Al amanecer regresó el barco perdido. La última entrada del diario llevaba la fecha de mañana.',
  ],
  [
    'pt-BR',
    'O farol',
    'O mapa',
    'Cartas',
    'A torre',
    'Ao amanhecer o navio perdido voltou. A última anotação no diário era de amanhã.',
  ],
] as const;
const places = [
  [
    'острова',
    'затерянного города',
    'северного порта',
    'пустыни',
    'зимнего леса',
    'королевства',
    'старой гавани',
    'долины ветров',
  ],
  [
    'of the island',
    'of the lost city',
    'of the northern port',
    'of the desert',
    'of the winter forest',
    'of the kingdom',
    'of the old harbor',
    'of the valley',
  ],
  [
    'de la isla',
    'de la ciudad perdida',
    'del puerto norte',
    'del desierto',
    'del bosque',
    'del reino',
    'del puerto viejo',
    'del valle',
  ],
  [
    'da ilha',
    'da cidade perdida',
    'do porto norte',
    'do deserto',
    'da floresta',
    'do reino',
    'do porto antigo',
    'do vale',
  ],
];

export async function seedStage(tx: Prisma.TransactionClient) {
  // Все четыре личности и каталог фиксируются вместе. При повторе не восстанавливаем даже роли.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(3102, 1)`;
  const ids = profiles.map((name) => `stage:${name}`);
  const existing = await tx.devLoginIdentity.findMany({
    where: { id: { in: ids } },
  });
  if (existing.length === ids.length) return existing;
  if (existing.length || (await tx.account.count()))
    throw new Error('Ожидалась пустая база.');
  const tags = await tx.dictionaryName.findMany({
    where: { role: 'main', kind: 'tag' },
    orderBy: { text: 'asc' },
  });
  if (
    tags.length < 100 ||
    (await tx.dictionaryEntry.count({ where: { kind: 'fandom' } })) < 100
  )
    throw new Error('Нужны справочники.');
  const accounts = new Map<string, string>();
  for (const name of profiles) {
    const { id } = await tx.account.create({
      data: {
        canCreatePrivateStories: name === 'private',
        devIdentity: { create: { id: `stage:${name}` } },
        creationDraft: {
          create: {
            saveKey: randomUUID(),
            input: {
              ...emptyCreationInput('ru'),
              title: `Черновик: ${name}`,
              world: 'Станция на краю мира.',
            },
          },
        },
      },
    });
    accounts.set(name, id);
    if (name !== 'empty') await grantChapters(tx, id, 'stage:initial', 500);
    if (name === 'admin') await changeRole(tx, 'grant', id);
  }
  for (const text of ['Сонный компас', 'Маяк в полдень'])
    await tx.tagProposal.create({
      data: { text, exactKey: exactKey(text), status: 'rejected', revision: 2 },
    });

  // Импорт готовых книг по модели catalog-benchmark, без отправки заданий и списаний.
  for (let i = 0; i < 132; i++) {
    const publish = i < 128;
    const accountId = accounts.get(
      publish && i % 3 !== 0 ? 'user' : 'private',
    )!;
    const locale = i % 4;
    const row = settings[locale]!;
    const language = row[0];
    const title = `${row[1 + (Math.floor(i / 4) % 4)]} ${places[locale]![Math.floor(i / 16) % 8]}${publish ? '' : ' II'}`;
    const labels = [
      tags[i % tags.length]!.text,
      tags[(i + 23) % tags.length]!.text,
      [
        'Дождь на орбите',
        'Письма из глубины',
        'Северные часы',
        'Сады приливов',
        'Хранитель волн',
      ][i % 5]!,
    ];
    const input = readyCreationInputSchema.parse({
      ...emptyCreationInput(language),
      title,
      publish,
      world: `${title}. ${row[5]}`,
      fandom: [
        'Город туманов',
        'Город в тумане',
        'Сады Луны',
        'Море облаков',
        'Хроники залива',
      ][i % 5],
      tags: labels,
      classification: {
        fandom: null,
        tags: labels.map(() => ({ propose: true })),
      },
    });
    const operation = await tx.generationOperation.create({
      data: {
        accountId,
        input,
        requestKey: randomUUID(),
        draftId: randomUUID(),
        draftRevision: 1,
        status: 'succeeded',
        completedAt: new Date(),
      },
    });
    const paragraph = await preparedFirstChapter(input);
    const chapters = Array.from({ length: 1 + (i % 7) }, (_, j) => ({
      number: j + 1,
      text: `${title} · ${j + 1}\n\n${row[5]}\n\n${(paragraph + '\n\n').repeat(1 + (i % 9)).trim()}`,
    }));
    const story = await tx.story.create({
      data: {
        accountId,
        operationId: operation.id,
        input,
        published: publish,
        revision: chapters.length,
        chapters: { createMany: { data: chapters } },
      },
    });
    await classifyNewStory(tx, story.id, input);
  }
  return tx.devLoginIdentity.findMany({ where: { id: { in: ids } } });
}
