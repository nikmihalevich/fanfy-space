import { Prisma } from '../generated/prisma/client.js';

// Внешний фильтр по accountId применяется ко всем веткам. Содержимое книг,
// ключи сессий, параметры запросов и свободный текст аудита в ленту не входят.
export const activity = Prisma.sql`
  SELECT id,"createdAt",id "accountId",'registration' event,NULL::text kind,NULL::text status,
    NULL::uuid "operationId",NULL::uuid "bookId",NULL::int available,NULL::int reserved
  FROM "Account"
  UNION ALL SELECT id,"createdAt","accountId",'signIn',NULL,NULL,NULL,NULL,NULL,NULL FROM "Session"
  UNION ALL SELECT id,"createdAt","accountId",'bookCreated',NULL,NULL,"operationId",id,NULL,NULL FROM "Story"
  UNION ALL SELECT id,"createdAt","accountId",'generationStarted',kind,NULL,id,"targetStoryId",NULL,NULL FROM "GenerationOperation"
  UNION ALL SELECT g.id,g."completedAt",g."accountId",'generationFinished',g.kind,g.status,g.id,coalesce(g."targetStoryId",s.id),NULL,NULL
    FROM "GenerationOperation" g LEFT JOIN "Story" s ON s."operationId"=g.id WHERE g."completedAt" IS NOT NULL
  UNION ALL SELECT id,"createdAt","accountId",'ledger',kind,NULL,"operationId",NULL,"availableDelta","reservedDelta" FROM "ChapterLedger"
  UNION ALL SELECT id,"createdAt","targetId",'audit',action,NULL,NULL,NULL,NULL,NULL FROM "AdminAction"
    WHERE action IN ('block','unblock','adjust','promote','demote','archive','purge','restore','revokeSessions','allow','deny','grant','revoke','owner','revokeOwner')
  UNION ALL SELECT a.id,a."createdAt",s."accountId",'audit',a.action,NULL,NULL,s.id,NULL,NULL
    FROM "AdminAction" a JOIN "Story" s ON s.id=a."targetId" WHERE a.action='withdraw'`;
