BEGIN;
ALTER TABLE "Account"
  ADD COLUMN "deletedAt" timestamptz(3),
  ADD COLUMN "purgedAt" timestamptz(3),
  ADD COLUMN "priorBlock" timestamptz(3),
  ADD CHECK ("deletedAt" IS NULL OR "blockedAt" IS NOT NULL),
  ADD CHECK ("purgedAt" IS NULL OR ("deletedAt" IS NOT NULL AND "availableChapters"=0 AND "reservedChapters"=0));
ALTER TABLE "Story" ADD COLUMN "hiddenByDeletion" boolean NOT NULL DEFAULT false,
  ADD CHECK (NOT "hiddenByDeletion" OR NOT published);
CREATE INDEX account_stories ON "Story" ("accountId");
CREATE INDEX account_actions ON "AdminAction" ("targetId",action,"createdAt" DESC);

-- Проводки ссылаются на операции. После удаления оставляем только историю,
-- разрывая ссылки на главы и удаляя снимки ввода.
ALTER TABLE "GenerationOperation" ADD COLUMN redacted boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT "GenerationOperation_kind",
  ADD CONSTRAINT "GenerationOperation_kind" CHECK (
    (redacted AND kind IN ('first_chapter','continuation','rewrite') AND status IN ('failed','succeeded')
      AND input='{}'::jsonb AND "targetStoryId" IS NULL AND "resultChapterId" IS NULL)
    OR (NOT redacted AND (
      (kind = 'first_chapter' AND "targetStoryId" IS NULL AND "resultChapterId" IS NULL) OR
      (kind = 'continuation' AND "targetStoryId" IS NOT NULL AND ((status = 'succeeded') = ("resultChapterId" IS NOT NULL))) OR
      (kind = 'rewrite' AND "targetStoryId" IS NOT NULL AND "resultChapterId" IS NULL)
    ))
  );
CREATE OR REPLACE FUNCTION protect_generation_operation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.redacted AND NOT OLD.redacted AND
     (to_jsonb(NEW) - ARRAY['input','targetStoryId','resultChapterId','redacted']) =
     (to_jsonb(OLD) - ARRAY['input','targetStoryId','resultChapterId','redacted']) AND
     EXISTS (SELECT FROM "Account" WHERE id=OLD."accountId" AND "purgedAt" IS NOT NULL)
  THEN RETURN NEW; END IF;
  IF NEW.id <> OLD.id OR NEW."accountId" <> OLD."accountId" OR NEW."requestKey" <> OLD."requestKey"
    OR NEW."draftId" <> OLD."draftId" OR NEW."draftRevision" <> OLD."draftRevision" OR NEW.input <> OLD.input
    OR NEW."createdAt" <> OLD."createdAt" OR NEW.kind <> OLD.kind OR NEW.redacted
    OR NEW."targetStoryId" IS DISTINCT FROM OLD."targetStoryId"
    OR OLD.status IN ('succeeded', 'failed') THEN
    RAISE EXCEPTION 'Immutable generation operation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION protect_chapter_candidate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND EXISTS (SELECT FROM "Account" WHERE id=OLD."accountId" AND "purgedAt" IS NOT NULL)
  THEN RETURN OLD; END IF;
  IF TG_OP='DELETE' OR OLD.choice IS NOT NULL OR
    (to_jsonb(NEW) - 'choice' - 'decidedAt') <> (to_jsonb(OLD) - 'choice' - 'decidedAt') THEN
    RAISE EXCEPTION 'Immutable chapter candidate';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION check_authoring_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id uuid; available integer; reserved integer; active_count integer; purged boolean;
BEGIN
  -- Итог массового обезличивания проверяется отложенным триггером Account
  -- один раз, без повторного обхода всей истории для каждой операции.
  IF TG_TABLE_NAME='GenerationOperation' AND TG_OP='UPDATE' THEN
    IF NEW.redacted AND NOT OLD.redacted THEN RETURN NULL; END IF;
  END IF;
  IF TG_TABLE_NAME = 'Account' THEN owner_id := NEW.id; ELSE owner_id := NEW."accountId"; END IF;
  SELECT "availableChapters", "reservedChapters", "purgedAt" IS NOT NULL INTO available, reserved, purged FROM "Account" WHERE id = owner_id;
  SELECT count(*) INTO active_count FROM "GenerationOperation" WHERE "accountId" = owner_id AND status IN ('queued', 'running');
  IF reserved <> active_count OR
    available <> (SELECT COALESCE(sum("availableDelta"), 0) FROM "ChapterLedger" WHERE "accountId" = owner_id) OR
    reserved <> (SELECT COALESCE(sum("reservedDelta"), 0) FROM "ChapterLedger" WHERE "accountId" = owner_id) THEN
    RAISE EXCEPTION 'Inconsistent chapter balance';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "GenerationOperation" o WHERE o."accountId" = owner_id AND
    (o.redacted <> purged OR (NOT purged AND (
      (o.kind = 'first_chapter' AND ((o.status = 'succeeded') <> EXISTS (
        SELECT 1 FROM "Story" s JOIN "Chapter" c ON c."storyId" = s.id AND c.number = 1 WHERE s."operationId" = o.id
      ))) OR
      (o.kind = 'continuation' AND o.status = 'succeeded' AND NOT EXISTS (
        SELECT 1 FROM "Chapter" c WHERE c.id = o."resultChapterId" AND c."storyId" = o."targetStoryId"
          AND c.number = (o.input->>'nextChapterNumber')::integer
      )) OR
      (o.kind = 'rewrite' AND ((o.status = 'succeeded') <> EXISTS (
        SELECT 1 FROM "ChapterCandidate" c WHERE c."operationId" = o.id AND c."storyId" = o."targetStoryId"
          AND c."chapterId" = (o.input->>'baseChapterId')::uuid
          AND c."expectedStoryRevision" = (o.input->>'expectedStoryRevision')::integer
          AND c."originalText" = o.input->>'baseText'
      )))
    )))
  ) THEN RAISE EXCEPTION 'Inconsistent generation result'; END IF;
  IF EXISTS (
    SELECT 1 FROM "ChapterCandidate" c JOIN "GenerationOperation" o ON o.id = c."operationId"
    WHERE c."accountId" = owner_id AND (
      purged OR o.kind <> 'rewrite' OR o.status <> 'succeeded' OR
      o."targetStoryId" IS DISTINCT FROM c."storyId" OR
      (o.input->>'baseChapterId')::uuid IS DISTINCT FROM c."chapterId" OR
      (o.input->>'expectedStoryRevision')::integer IS DISTINCT FROM c."expectedStoryRevision" OR
      o.input->>'baseText' IS DISTINCT FROM c."originalText"
    )
  ) THEN RAISE EXCEPTION 'Inconsistent chapter candidate'; END IF;
  RETURN NULL;
END;
$$;
COMMIT;
