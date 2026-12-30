import { createHash } from 'node:crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  publicCatalogSchema,
  publicStorySchema,
} from '@fanfy/api-contracts/reading';
import type { CatalogFacets, CatalogQuery } from '@fanfy/api-contracts/reading';
import { Prisma } from '../generated/prisma/client.js';
import { searchKey } from '../dictionary/matching.js';
import { InfrastructureService } from '../infrastructure/infrastructure.service.js';

type Classification = {
  fandom: string;
  fandomSlug: string;
  tags: string[];
  tagSlugs: string[];
};
type SummaryRow = {
  id: string;
  title: string;
  language: string;
  classification: Classification;
  createdAt: Date;
  chapterCount: number;
  excerpt: string;
};
// Сырой список в анкете может содержать ещё не одобренные предложения.
const metadata = (locale: string) => Prisma.sql`
  s.id, s.input->>'title' AS title, s.input->>'language' AS language,
  (SELECT jsonb_build_object(
    'fandom',coalesce(max(label) FILTER (WHERE kind='fandom'),s.input->>'fandom',''),
    'fandomSlug',coalesce(max(slug) FILTER (WHERE kind='fandom'),''),
    'tags',coalesce(jsonb_agg(label ORDER BY label,slug) FILTER (WHERE kind='tag'),'[]'),
    'tagSlugs',coalesce(jsonb_agg(slug ORDER BY label,slug) FILTER (WHERE kind='tag'),'[]'))
   FROM (SELECT e.kind,d.slug,coalesce(t.text,n.text) label
     FROM "StoryEntry" e JOIN "DictionaryEntry" d ON d.id=e."entryId"
     JOIN "DictionaryName" n ON n."entryId"=d.id AND n.role='main'
     LEFT JOIN "DictionaryName" t ON t."entryId"=d.id AND t.locale=${locale}
     WHERE e."storyId"=s.id) names) AS classification`;
const published = Prisma.sql`s.published = true AND EXISTS (
  SELECT 1 FROM "Chapter" c WHERE c."storyId" = s.id AND c.number = 1
)`;

type FacetRow = {
  id: string;
  kind: 'tag' | 'fandom';
  value: string;
  label: string;
  count: number;
  terms: string[] | null;
  main: string;
  translations: CatalogFacets['tags'][number]['translations'] | null;
  redirects: string[] | null;
};
async function dictionary(tx: Prisma.TransactionClient, locale: string) {
  const rows = await tx.$queryRaw<FacetRow[]>`
    SELECT d.id,d.kind::text,d.slug AS value,d."publicCount" AS count,
      coalesce(max(n.text) FILTER (WHERE n.locale=${locale}),max(n.text) FILTER (WHERE n.role='main')) AS label,
      max(n.text) FILTER (WHERE n.role='main') AS main,
      jsonb_object_agg(n.locale,n.text) FILTER (WHERE n.locale IS NOT NULL) AS translations,
      array_agg(n.text ORDER BY n.text) FILTER (WHERE n.role='alias') AS terms,r.redirects
    FROM "DictionaryEntry" d JOIN "DictionaryName" n ON n."entryId"=d.id
    LEFT JOIN (SELECT "mergedIntoId",array_agg(slug ORDER BY slug) redirects
      FROM "DictionaryEntry" WHERE "mergedIntoId" IS NOT NULL GROUP BY "mergedIntoId") r ON r."mergedIntoId"=d.id
    WHERE d."publicCount">0 AND d."mergedIntoId" IS NULL
    GROUP BY d.id,r.redirects ORDER BY count DESC,label,value`;
  const lookup = {
    tag: new Map<string, string>(),
    fandom: new Map<string, string>(),
  };
  const options: Record<FacetRow['kind'], CatalogFacets['tags']> = {
    tag: [],
    fandom: [],
  };
  for (const {
    id,
    kind,
    value,
    label,
    count,
    terms,
    redirects,
    main,
    translations,
  } of rows) {
    lookup[kind].set(value, id);
    for (const slug of redirects ?? []) lookup[kind].set(slug, id);
    options[kind].push({
      value,
      label,
      count,
      ...(translations ? { main, translations } : {}),
      ...(terms ? { terms } : {}),
      ...(redirects ? { redirects } : {}),
    });
  }
  return { lookup, options };
}

@Injectable()
export class ReadingService {
  constructor(
    @Inject(InfrastructureService)
    private readonly infrastructure: InfrastructureService,
  ) {}

  catalog(query: CatalogQuery) {
    const conditions = [published];
    const locale = query.locale ?? 'ru';
    if (query.language)
      conditions.push(Prisma.sql`s.input->>'language' = ${query.language}`);
    if (query.search) {
      const key = searchKey(query.search);
      // position не превращает %, _ и обратную косую черту в шаблон поиска.
      conditions.push(Prisma.sql`(
        position(${key} in replace(lower(regexp_replace(normalize(s.input->>'title'), '[[:space:]]+', ' ', 'g')), 'ё','е')) > 0 OR s.id IN (
          SELECT e."storyId" FROM "StoryEntry" e WHERE e."entryId" IN (
            SELECT n."entryId" FROM "DictionaryName" n WHERE position(${key} in n."searchKey")>0)
        )
      )`);
    }
    const after = query.cursor
      ? Prisma.sql`AND (s."createdAt", s.id) < (${new Date(query.cursor.slice(0, 24))}, ${query.cursor.slice(25)}::uuid)`
      : Prisma.empty;
    return this.infrastructure.database.$transaction(
      async (transaction) => {
        const { lookup, options } = await dictionary(transaction, locale);
        const selected = new Set(query.tags.map((tag) => lookup.tag.get(tag)));
        if (query.fandom) selected.add(lookup.fandom.get(query.fandom));
        for (const id of selected)
          conditions.push(
            id
              ? Prisma.sql`s.id IN (SELECT "storyId" FROM "StoryEntry" WHERE "entryId"=${id}::uuid)`
              : Prisma.sql`false`,
          );
        const where = Prisma.join(conditions, ' AND ');
        const rows = await transaction.$queryRaw<SummaryRow[]>(Prisma.sql`
        SELECT ${metadata(locale)}, s."createdAt",
          (SELECT count(*)::int FROM "Chapter" c WHERE c."storyId" = s.id) AS "chapterCount",
          (SELECT left(c.text, 180) FROM "Chapter" c WHERE c."storyId" = s.id AND c.number = 1) AS excerpt
        FROM "Story" s WHERE ${where} ${after}
        ORDER BY s."createdAt" DESC, s.id DESC LIMIT 13
      `);
        const [count] = await transaction.$queryRaw<
          { total: number }[]
        >(Prisma.sql`
        SELECT count(*)::int AS total FROM "Story" s WHERE ${where}
      `);
        // Варианты фильтров не ограничены текущей страницей и не включают приватные книги.
        const languages = await transaction.$queryRaw<
          { value: string }[]
        >(Prisma.sql`
        SELECT language AS value FROM "LanguageCount" WHERE "publicCount">0 ORDER BY language
      `);
        const last = rows[11];
        const { facets, ...page } = publicCatalogSchema.parse({
          items: rows.slice(0, 12).map((row) => ({
            id: row.id,
            title: row.title,
            language: row.language,
            ...row.classification,
            chapterCount: row.chapterCount,
            excerpt: row.excerpt.slice(0, 180),
          })),
          total: count?.total ?? 0,
          nextCursor:
            rows.length > 12 && last
              ? `${last.createdAt.toISOString()}_${last.id}`
              : null,
          facets: {
            fandoms: options.fandom,
            tags: options.tag,
            languages: languages.map(({ value }) => value),
          },
        });
        const facetsVersion = createHash('sha256')
          .update(JSON.stringify([locale, facets]))
          .digest('hex');
        return query.facetsVersion === facetsVersion
          ? { ...page, facetsVersion }
          : { ...page, facetsVersion, facets };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async story(id: string, locale = 'ru') {
    // Явная проекция не допускает попадания владельца, анкеты или кандидата в ответ.
    const rows = await this.infrastructure.database.$queryRaw<
      {
        id: string;
        title: string;
        language: string;
        classification: Classification;
        revision: number;
        chapters: { id: string; number: number; text: string }[];
      }[]
    >(Prisma.sql`
      SELECT ${metadata(locale)}, s.revision,
        (SELECT jsonb_agg(jsonb_build_object('id', c.id, 'number', c.number, 'text', c.text) ORDER BY c.number)
          FROM "Chapter" c WHERE c."storyId" = s.id) AS chapters
      FROM "Story" s WHERE s.id = ${id}::uuid AND ${published}
    `);
    if (!rows[0]) throw new NotFoundException();
    const { classification, ...story } = rows[0];
    return publicStorySchema.parse({ ...story, ...classification });
  }
}
