import { studioView } from '../ai/view.js';
import { readCatalog } from '../sales/catalog.js';
import { orderList, revenue } from './sales-report.js';
import { audience } from '../ai/audience.js';
import { journal, settingsSnapshot } from '../ai/journal.js';
import {
  NotFoundException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  consoleResult,
  type ConsoleQuery,
  type ConsoleRow,
} from '@fanfy/api-contracts/admin';
import { Prisma } from '../generated/prisma/client.js';
import { readAi } from './settings.js';
import { activity } from './activity.js';
import { accountActions, visiblePeople } from './people.js';
import { monitor, workerState } from './monitor.js';

type Tx = Prisma.TransactionClient;
const sql = Prisma.sql;
const visible = sql`(s.published AND EXISTS (SELECT FROM "Chapter" c WHERE c."storyId"=s.id AND c.number=1))`;
const delayed = sql`(s.status='running' AND s."leaseUntil"<=now())`;
const sources = {
  activity,
  users: sql`SELECT s.id,s."createdAt",s."adminRevision" revision,s."availableChapters" available,s."reservedChapters" reserved,
 (s."canCreatePrivateStories" OR (s."purgedAt" IS NULL AND EXISTS (SELECT FROM "SalesOrder" o WHERE o."accountId"=s.id AND o.status='paid'))) privacy,coalesce(a.role='admin',false) admin,coalesce(a.role='owner',false) owner,
 CASE WHEN s."purgedAt" IS NOT NULL THEN 'purged' WHEN s."deletedAt" IS NOT NULL THEN 'deleted'
 WHEN s."blockedAt" IS NULL THEN 'active' ELSE 'blocked' END status FROM "Account" s LEFT JOIN "AccountAccess" a ON a."accountId"=s.id`,
  books: sql`SELECT s.id,s."createdAt",s."accountId",s.revision,
 EXISTS(SELECT FROM "AccountAccess" a WHERE a."accountId"=s."accountId" AND a.role='owner') owner,
 CASE WHEN ${visible} THEN 'public' WHEN s."withdrawnAt" IS NOT NULL THEN 'withdrawn' ELSE 'private' END status,
 CASE WHEN ${visible} THEN s.input->>'title' END title,
 CASE WHEN ${visible} THEN (SELECT string_agg(n.text, ', ' ORDER BY e.kind,n.text) FROM "StoryEntry" e JOIN "DictionaryName" n ON n."entryId"=e."entryId" AND n.role='main' WHERE e."storyId"=s.id) END classification,
 (SELECT count(*)::int FROM "Chapter" c WHERE c."storyId"=s.id) chapters FROM "Story" s`,
  generations: sql`SELECT s.id,s."accountId",coalesce(s."targetStoryId",b.id) "bookId",s."createdAt",s.status,s.kind,
 floor(extract(epoch from (coalesce(s."completedAt",now())-s."createdAt")))::float8 seconds,coalesce(${delayed},false) late,
 CASE WHEN s.status='failed' THEN 'GENERATION_FAILED' END error
 FROM "GenerationOperation" s LEFT JOIN "Story" b ON b."operationId"=s.id`,
  audit: sql`SELECT id,"createdAt","actorId" "accountId",action kind,"targetId",action IN (${accountActions}) "accountTarget",revision,reason,difference FROM "AdminAction"`,
  ledger: sql`SELECT id,"createdAt","accountId","operationId",kind,"availableDelta" available,"reservedDelta" reserved FROM "ChapterLedger"`,
  sessions: sql`SELECT id,"createdAt","accountId","expiresAt" FROM "Session" WHERE "revokedAt" IS NULL AND "expiresAt">now()`,
};
type List = keyof typeof sources;
type Summary = {
  total: number;
  success: number;
  errors: number;
  currency?: string;
  spent?: string;
}[];
async function list(
  tx: Tx,
  key: List,
  q: Partial<ConsoleQuery>,
  limit = 4,
  owner = false,
  summary?: Summary,
) {
  const clauses = [sql`true`];
  let rank = Prisma.empty;
  if (key === 'users' && !q.id && !q.account && !q.status)
    clauses.push(sql`status IN ('active','blocked')`);
  if (key === 'users') {
    const term = q.email ?? q.fragment;
    if (term) {
      const verified = sql`FROM "AuthIdentity" i WHERE i."accountId"=r.id AND i."emailVerified"`;
      const exact = sql`EXISTS(SELECT ${verified} AND lower(i.email)=lower(${term}))`;
      const prefix = /^[a-f\d]{8}$/i.test(term)
        ? sql`id BETWEEN ${term + '-0000-0000-0000-000000000000'}::uuid AND ${term + '-ffff-ffff-ffff-ffffffffffff'}::uuid`
        : sql`false`;
      const partial = sql`EXISTS(SELECT ${verified} AND strpos(lower(i.email),lower(${term}))>0)`;
      clauses.push(
        owner
          ? sql`((${partial} AND status<>'purged') OR ${prefix})`
          : sql`(${exact} AND status<>'purged')`,
      );
      if (owner) rank = sql`${exact} DESC,(${prefix})::int DESC,`;
    }
    if (q.role)
      clauses.push(
        q.role === 'owner'
          ? sql`owner`
          : q.role === 'admin'
            ? sql`admin`
            : sql`NOT owner AND NOT admin`,
      );
    if (q.privacy) clauses.push(sql`privacy=${q.privacy === 'yes'}`);
    if (q.minBalance !== undefined)
      clauses.push(sql`available>=${q.minBalance}`);
    if (q.maxBalance !== undefined)
      clauses.push(sql`available<=${q.maxBalance}`);
  }
  if (q.id) clauses.push(sql`id=${q.id}::uuid`);
  if (q.account)
    clauses.push(
      key === 'users'
        ? sql`id=${q.account}::uuid`
        : sql`"accountId"=${q.account}::uuid`,
    );
  if (q.book && key === 'generations')
    clauses.push(sql`"bookId"=${q.book}::uuid`);
  if (key === 'generations') {
    if (q.provider) clauses.push(sql`provider=${q.provider}`);
    if (q.aiModel) clauses.push(sql`"aiModel"=${q.aiModel}::uuid`);
    if (q.source) clauses.push(sql`source=${q.source}`);
    if (q.promptVersion) clauses.push(sql`"promptVersion"=${q.promptVersion}`);
    if (q.errorType)
      clauses.push(sql`strpos(lower(error),lower(${q.errorType}))>0`);
    if (owner && q.currency) clauses.push(sql`currency=${q.currency}`);
    if (owner && q.low) clauses.push(sql`cost::numeric>=${q.low}::numeric`);
    if (owner && q.high) clauses.push(sql`cost::numeric<=${q.high}::numeric`);
  }
  if (q.status && ['users', 'books', 'generations'].includes(key)) {
    if (q.status === 'late' && key === 'generations') clauses.push(sql`late`);
    else if (q.status === 'working')
      clauses.push(sql`status IN ('queued','running')`);
    else if (q.status === 'errors')
      clauses.push(sql`status IN ('failed','cancelled','unknown')`);
    else clauses.push(sql`status=${q.status}`);
  }
  if (q.kind && ['generations', 'ledger', 'audit'].includes(key))
    clauses.push(sql`kind=${q.kind}`);
  if (q.kind && key === 'activity') clauses.push(sql`event=${q.kind}`);
  if (q.from)
    clauses.push(sql`"createdAt">=${q.from + 'T00:00:00Z'}::timestamptz`);
  if (q.until)
    clauses.push(sql`"createdAt"<${q.until + 'T00:00:00Z'}::timestamptz`);
  if (q.q) {
    const match = /^[\da-f]{8}$/i.test(q.q)
      ? sql`id BETWEEN ${q.q + '-0000-0000-0000-000000000000'}::uuid AND ${q.q + '-ffff-ffff-ffff-ffffffffffff'}::uuid`
      : /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(q.q)
        ? sql`id=${q.q}::uuid`
        : sql`false`;
    clauses.push(
      key === 'books'
        ? sql`(${match} OR strpos(lower(title),lower(${q.q}))>0)`
        : key === 'audit'
          ? sql`(${match} OR "targetId"::text=lower(${q.q}))`
          : key === 'ledger'
            ? sql`(${match} OR "operationId"::text=lower(${q.q}))`
            : match,
    );
  }
  const order =
    q.sort === 'oldest'
      ? sql`"createdAt",id`
      : q.sort === 'id'
        ? sql`id`
        : sql`"createdAt" DESC,id DESC`;
  const tie = key === 'activity' ? sql`,event` : Prisma.empty;
  const filtered = sql`FROM (${key === 'generations' ? journal(owner, q) : sources[key]}) r WHERE ${Prisma.join(clauses, ' AND ')}`;
  if (summary)
    summary.push(
      ...(await tx.$queryRaw<Summary>(
        sql`SELECT count(*)::int total,count(*) FILTER(WHERE status='succeeded')::int success,count(*) FILTER(WHERE status IN ('failed','cancelled','unknown'))::int errors ${owner ? sql`,currency,trim_scale(sum(cost::numeric))::text spent` : Prisma.empty} ${filtered} ${owner ? sql`GROUP BY currency` : Prisma.empty}`,
      )),
    );
  const rows = await tx.$queryRaw<ConsoleRow[]>(
    sql`SELECT * ${filtered} ORDER BY ${rank}${order}${tie} LIMIT ${limit} OFFSET ${((q.page ?? 1) - 1) * (q.size ?? 10)}`,
  );
  if (key === 'activity')
    for (const row of rows) {
      for (const field of ['kind', 'status', 'available', 'reserved'] as const)
        if (row[field] == null) delete row[field];
    }
  return rows;
}

async function overview(tx: Tx, n: number) {
  const day = 86400000;
  const end = (Math.floor(Date.now() / day) + 1) * day;
  const date = (i: number) =>
    new Date(end + i * day).toISOString().slice(0, 10);
  const start = new Date(end - 2 * n * day);
  const stop = new Date(end);
  const groups = await tx.$queryRaw<
    {
      date: string;
      metric: 'users' | 'books' | 'chapters' | 'generations' | 'failed';
      count: number;
    }[]
  >`
 SELECT (t AT TIME ZONE 'UTC')::date::text date,metric,count(*)::int count FROM (
 SELECT "createdAt" t,'users' metric FROM "Account"
 UNION ALL SELECT "createdAt",'books' FROM "Story"
 UNION ALL SELECT "completedAt",'chapters' FROM "GenerationOperation" WHERE status='succeeded' AND kind IN ('first_chapter','continuation')
 UNION ALL SELECT "createdAt",'generations' FROM "GenerationOperation"
 UNION ALL SELECT "createdAt",'failed' FROM "GenerationOperation" WHERE status='failed'
 ) events WHERE t>=${start} AND t<${stop} GROUP BY 1,2`;
  const zero = { users: 0, books: 0, chapters: 0, generations: 0, failed: 0 };
  const current = { ...zero },
    previous = { ...zero },
    days = Array.from({ length: n }, (_, i) => ({
      ...zero,
      date: date(i - n),
    }));
  for (const g of groups) {
    const d = days.find((v) => v.date === g.date);
    if (d) {
      d[g.metric] = g.count;
      current[g.metric] += g.count;
    } else previous[g.metric] += g.count;
  }
  return {
    from: date(-n),
    until: date(0),
    current,
    previous,
    days,
    late: await tx.generationOperation.count({
      where: { status: 'running', leaseUntil: { lte: new Date() } },
    }),
    recent: {
      users: await list(tx, 'users', {}),
      books: await list(tx, 'books', {}),
      generations: await list(tx, 'generations', {}),
    },
  };
}

export async function queryConsole(
  tx: Tx,
  actor: { id: string; owner: boolean; canReveal: boolean },
  q: ConsoleQuery,
  version: string,
) {
  const { section } = q;
  if ((section === 'sales' || section === 'revenue') && !actor.owner)
    throw new ForbiddenException();
  if (q.fragment && !actor.owner) throw new ForbiddenException();
  if (!actor.owner && (q.currency || q.low || q.high))
    throw new ForbiddenException();
  const summary: Summary | undefined =
    section === 'generations' ? [] : undefined;
  let rows: ConsoleRow[] = [],
    subject: ConsoleRow | undefined,
    selected: ConsoleRow | undefined;
  if (section === 'search') {
    if (!q.q) throw new UnprocessableEntityException();
    for (const key of ['users', 'books', 'generations'] as const)
      rows.push(
        ...(await list(tx, key, { q: q.q })).map((row) => ({
          ...row,
          kind: key,
        })),
      );
  } else if (Object.hasOwn(sources, section)) {
    if (['ledger', 'sessions', 'activity'].includes(section) && !q.account)
      throw new UnprocessableEntityException();
    rows = await list(tx, section as List, q, q.size + 1, actor.owner, summary);
    if (q.detail) {
      selected = rows.find((row) => row.id === q.detail);
      if (!selected)
        [selected] = await list(
          tx,
          section as List,
          { id: q.detail, account: q.account, book: q.book },
          1,
          actor.owner,
        );
    }
  }
  if (q.account || q.book) {
    [subject] = await list(tx, q.book ? 'books' : 'users', {
      id: q.book ?? q.account,
    });
    if (!subject) throw new NotFoundException();
    if (!q.book) {
      const [details] = await tx.$queryRaw<
        Pick<
          ConsoleRow,
          | 'deletedAt'
          | 'manualPrivacy'
          | 'paidPrivacy'
          | 'blockedAt'
          | 'reason'
          | 'bookCount'
          | 'publicBooks'
          | 'hiddenBooks'
        >[]
      >`
        SELECT a."deletedAt",coalesce(a."priorBlock",CASE WHEN a."deletedAt" IS NULL THEN a."blockedAt" END) "blockedAt",
          a."canCreatePrivateStories" "manualPrivacy",
          (a."purgedAt" IS NULL AND EXISTS (SELECT FROM "SalesOrder" o WHERE o."accountId"=a.id AND o.status='paid')) "paidPrivacy",
          (SELECT reason FROM "AdminAction" WHERE "targetId"=a.id AND action='block' ORDER BY "createdAt" DESC LIMIT 1) reason,
          (SELECT max("createdAt") FROM "Session" WHERE "accountId"=a.id) "lastLogin",
          (SELECT count(*)::int FROM "GenerationOperation" WHERE "accountId"=a.id) "generationCount",
          count(s.id)::int "bookCount",count(*) FILTER(WHERE s.published)::int "publicBooks",
          count(*) FILTER(WHERE s."hiddenByDeletion")::int "hiddenBooks"
        FROM "Account" a LEFT JOIN "Story" s ON s."accountId"=a.id WHERE a.id=${q.account}::uuid GROUP BY a.id`;
      Object.assign(subject, details);
      if (actor.owner && !subject.owner) {
        const access = await tx.accountAccess.findUnique({
          where: { accountId: subject.id },
        });
        subject.audience = await audience(tx);
        subject.aiTester = !!access?.aiTester;
        subject.salesTester = !!access?.salesTester;
        if (subject.admin) subject.canReveal = access?.canReveal;
      }
      if (!subject.blockedAt) delete subject.reason;
    }
  }
  const ai =
    actor.owner &&
    ['models', 'prompts', 'testing', 'scenarios'].includes(section)
      ? await readAi(tx, q)
      : undefined;
  const orders = section === 'orders' ? await orderList(tx, q) : undefined;
  const result = {
    orders: orders?.slice(0, q.size),
    revenue: section === 'revenue' ? await revenue(tx, q) : undefined,
    summary,
    settingsSnapshot:
      actor.owner && section === 'generations' && selected
        ? await settingsSnapshot(tx, selected.id)
        : undefined,
    ...(await studioView(tx, actor.owner, q)),
    worker: await workerState(tx),
    monitor: section === 'monitor' ? await monitor(tx, q.days) : undefined,
    recentActivity:
      section === 'generations' && q.account && !q.book
        ? await list(tx, 'activity', { account: q.account }, 3)
        : undefined,
    actor: actor.id,
    actorOwner: actor.owner,
    actorCanReveal: actor.canReveal,
    version,
    environment: process.env.FNF_SERVER_MODE === 'stage' ? 'stage' : 'local',
    pending: await tx.tagProposal.count({ where: { status: 'pending' } }),
    subject,
    selected,
    rows: rows.slice(0, q.size),
    more: ai?.more ?? (orders ?? rows).length > q.size,
    ai: ai?.data,
    overview: section === 'home' ? await overview(tx, q.days) : undefined,
    catalog: section === 'sales' ? await readCatalog(tx) : undefined,
    sales:
      actor.owner && (section === 'home' || section === 'sales')
        ? await tx.salesSettings.findFirstOrThrow({
            select: { mode: true, revision: true },
          })
        : undefined,
  };
  const payload = consoleResult.parse(JSON.parse(JSON.stringify(result)));
  const people = await visiblePeople(
    tx,
    actor.owner,
    section,
    payload,
    q.email ?? q.fragment,
  );
  return consoleResult.parse({ ...payload, people });
}
