BEGIN;
ALTER TABLE "Chapter" ADD COLUMN "textVersion" int NOT NULL DEFAULT 1;
CREATE TABLE "AiMemory" (
  id uuid PRIMARY KEY REFERENCES "AiCall"(id),
  "chapterId" uuid NOT NULL REFERENCES "Chapter"(id) ON DELETE CASCADE,
  "textVersion" int NOT NULL, facts jsonb NOT NULL,
  UNIQUE("chapterId","textVersion")
);
ALTER TABLE "AiCall" ADD COLUMN "storyId" uuid, ADD COLUMN "textVersion" int,
  ADD COLUMN "chapterNumber" int, ADD COLUMN "parentId" uuid,
  ADD COLUMN preparation boolean NOT NULL DEFAULT false,
  ADD COLUMN expires timestamptz(3), ADD COLUMN received timestamptz(3),
  ADD COLUMN "contextSize" int, ADD COLUMN "memoryId" uuid, ADD COLUMN "testBook" uuid;
CREATE INDEX "AiCall_storyId_chapterNumber_idx" ON "AiCall"("storyId","chapterNumber");
CREATE UNIQUE INDEX memory_pending ON "AiCall"("chapterId","textVersion")
  WHERE background AND status IN ('queued','running');
COMMIT;
