BEGIN;
ALTER TABLE "GenerationOperation" ADD COLUMN external boolean NOT NULL DEFAULT false;
ALTER TABLE "AiCall" ADD COLUMN test jsonb, ADD COLUMN messages jsonb, ADD COLUMN favorite boolean NOT NULL DEFAULT false,
  ADD COLUMN finish text, ADD COLUMN "operationId" uuid, ADD COLUMN "chapterId" uuid,
  ADD CHECK (sandbox OR (test IS NULL AND messages IS NULL AND NOT favorite));
CREATE UNIQUE INDEX "AiCall_operationId_background_key" ON "AiCall"("operationId",background);
CREATE TABLE "AiWork" (id text PRIMARY KEY, content jsonb NOT NULL, updated timestamptz(3) NOT NULL);
CREATE TABLE "AiConsent" (subject uuid PRIMARY KEY, "accountId" uuid NOT NULL, recipients jsonb NOT NULL,
  revision int NOT NULL DEFAULT 1, granted boolean NOT NULL, updated timestamptz(3) NOT NULL);
COMMIT;
