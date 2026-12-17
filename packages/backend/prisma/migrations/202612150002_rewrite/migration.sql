BEGIN;

CREATE TABLE "RewriteDraft" (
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
CREATE TABLE "ChapterCandidate" (
  id uuid PRIMARY KEY,
  "accountId" uuid NOT NULL,
  "storyId" uuid NOT NULL,
  "chapterId" uuid NOT NULL,
  "operationId" uuid NOT NULL UNIQUE,
  "expectedStoryRevision" integer NOT NULL CHECK ("expectedStoryRevision" > 0),
  "originalText" text NOT NULL CHECK (length(btrim("originalText")) > 0),
  text text NOT NULL CHECK (length(btrim(text)) > 0),
  choice text,
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" timestamptz(3),
  CHECK ((choice IS NULL AND "decidedAt" IS NULL) OR
    (choice IS NOT NULL AND choice IN ('accept', 'keep_current') AND "decidedAt" IS NOT NULL)),
  UNIQUE ("operationId", "accountId"),
  FOREIGN KEY ("storyId", "accountId") REFERENCES "Story"(id, "accountId") ON DELETE RESTRICT,
  FOREIGN KEY ("chapterId", "storyId") REFERENCES "Chapter"(id, "storyId") ON DELETE RESTRICT,
  FOREIGN KEY ("operationId", "accountId") REFERENCES "GenerationOperation"(id, "accountId") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "ChapterCandidate_one_pending_story" ON "ChapterCandidate"("storyId") WHERE choice IS NULL;

ALTER TABLE "GenerationOperation" DROP CONSTRAINT "GenerationOperation_kind";
ALTER TABLE "GenerationOperation" ADD CONSTRAINT "GenerationOperation_kind" CHECK (
  (kind = 'first_chapter' AND "targetStoryId" IS NULL AND "resultChapterId" IS NULL) OR
  (kind = 'continuation' AND "targetStoryId" IS NOT NULL AND ((status = 'succeeded') = ("resultChapterId" IS NOT NULL))) OR
  (kind = 'rewrite' AND "targetStoryId" IS NOT NULL AND "resultChapterId" IS NULL)
);

CREATE FUNCTION protect_chapter_candidate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.choice IS NOT NULL OR
    (to_jsonb(NEW) - 'choice' - 'decidedAt') <> (to_jsonb(OLD) - 'choice' - 'decidedAt') THEN
    RAISE EXCEPTION 'Immutable chapter candidate';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "ChapterCandidate_immutable" BEFORE UPDATE OR DELETE ON "ChapterCandidate"
FOR EACH ROW EXECUTE FUNCTION protect_chapter_candidate();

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
      )) OR
      (o.kind = 'rewrite' AND ((o.status = 'succeeded') <> EXISTS (
        SELECT 1 FROM "ChapterCandidate" c WHERE c."operationId" = o.id AND c."storyId" = o."targetStoryId"
          AND c."chapterId" = (o.input->>'baseChapterId')::uuid
          AND c."expectedStoryRevision" = (o.input->>'expectedStoryRevision')::integer
          AND c."originalText" = o.input->>'baseText'
      )))
    )
  ) THEN RAISE EXCEPTION 'Inconsistent generation result'; END IF;
  IF EXISTS (
    SELECT 1 FROM "ChapterCandidate" c JOIN "GenerationOperation" o ON o.id = c."operationId"
    WHERE c."accountId" = owner_id AND (
      o.kind <> 'rewrite' OR o.status <> 'succeeded' OR
      o."targetStoryId" IS DISTINCT FROM c."storyId" OR
      (o.input->>'baseChapterId')::uuid IS DISTINCT FROM c."chapterId" OR
      (o.input->>'expectedStoryRevision')::integer IS DISTINCT FROM c."expectedStoryRevision" OR
      o.input->>'baseText' IS DISTINCT FROM c."originalText"
    )
  ) THEN RAISE EXCEPTION 'Inconsistent chapter candidate'; END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER "ChapterCandidate_consistency" AFTER INSERT OR UPDATE ON "ChapterCandidate"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_authoring_consistency();

COMMIT;
