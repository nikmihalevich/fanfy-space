BEGIN;

ALTER TABLE "Story" ADD CONSTRAINT "Story_id_accountId_key" UNIQUE (id, "accountId");
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_id_storyId_key" UNIQUE (id, "storyId");
ALTER TABLE "GenerationOperation"
  ADD COLUMN kind text NOT NULL DEFAULT 'first_chapter',
  ADD COLUMN "targetStoryId" uuid,
  ADD COLUMN "resultChapterId" uuid UNIQUE,
  ADD CONSTRAINT "GenerationOperation_resultChapterId_targetStoryId_key" UNIQUE ("resultChapterId", "targetStoryId"),
  ADD CONSTRAINT "GenerationOperation_target" FOREIGN KEY ("targetStoryId", "accountId") REFERENCES "Story"(id, "accountId") ON DELETE RESTRICT,
  ADD CONSTRAINT "GenerationOperation_chapter" FOREIGN KEY ("resultChapterId", "targetStoryId") REFERENCES "Chapter"(id, "storyId") ON DELETE RESTRICT,
  ADD CONSTRAINT "GenerationOperation_kind" CHECK (
    (kind = 'first_chapter' AND "targetStoryId" IS NULL AND "resultChapterId" IS NULL) OR
    (kind = 'continuation' AND "targetStoryId" IS NOT NULL AND ((status = 'succeeded') = ("resultChapterId" IS NOT NULL)))
  );

CREATE TABLE "ContinuationDraft" (
  "storyId" uuid PRIMARY KEY,
  "accountId" uuid NOT NULL,
  id uuid NOT NULL UNIQUE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  "saveKey" uuid NOT NULL,
  input jsonb NOT NULL,
  "operationId" uuid UNIQUE,
  UNIQUE ("storyId", "accountId"),
  UNIQUE ("operationId", "accountId"),
  FOREIGN KEY ("storyId", "accountId") REFERENCES "Story"(id, "accountId") ON DELETE RESTRICT,
  FOREIGN KEY ("operationId", "accountId") REFERENCES "GenerationOperation"(id, "accountId") ON DELETE RESTRICT
);

CREATE OR REPLACE FUNCTION protect_generation_operation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW."accountId" <> OLD."accountId" OR NEW."requestKey" <> OLD."requestKey"
    OR NEW."draftId" <> OLD."draftId" OR NEW."draftRevision" <> OLD."draftRevision" OR NEW.input <> OLD.input
    OR NEW."createdAt" <> OLD."createdAt" OR NEW.kind <> OLD.kind
    OR NEW."targetStoryId" IS DISTINCT FROM OLD."targetStoryId"
    OR OLD.status IN ('succeeded', 'failed') THEN
    RAISE EXCEPTION 'Immutable generation operation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION check_authoring_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id uuid; available integer; reserved integer; active_count integer;
BEGIN
  IF TG_TABLE_NAME = 'Account' THEN owner_id := NEW.id; ELSE owner_id := NEW."accountId"; END IF;
  SELECT "availableChapters", "reservedChapters" INTO available, reserved FROM "Account" WHERE id = owner_id;
  SELECT count(*) INTO active_count FROM "GenerationOperation" WHERE "accountId" = owner_id AND status IN ('queued', 'running');
  IF reserved <> active_count OR
    available <> (SELECT COALESCE(sum("availableDelta"), 0) FROM "ChapterLedger" WHERE "accountId" = owner_id) OR
    reserved <> (SELECT COALESCE(sum("reservedDelta"), 0) FROM "ChapterLedger" WHERE "accountId" = owner_id) THEN
    RAISE EXCEPTION 'Inconsistent chapter balance';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "GenerationOperation" o WHERE o."accountId" = owner_id AND (
      (o.kind = 'first_chapter' AND ((o.status = 'succeeded') <> EXISTS (
        SELECT 1 FROM "Story" s JOIN "Chapter" c ON c."storyId" = s.id AND c.number = 1 WHERE s."operationId" = o.id
      ))) OR
      (o.kind = 'continuation' AND o.status = 'succeeded' AND NOT EXISTS (
        SELECT 1 FROM "Chapter" c WHERE c.id = o."resultChapterId" AND c."storyId" = o."targetStoryId"
          AND c.number = (o.input->>'nextChapterNumber')::integer
      ))
    )
  ) THEN RAISE EXCEPTION 'Inconsistent generation result'; END IF;
  RETURN NULL;
END;
$$;

COMMIT;
