BEGIN;

ALTER TABLE "Account"
  ADD COLUMN "availableChapters" integer NOT NULL DEFAULT 0,
  ADD COLUMN "reservedChapters" integer NOT NULL DEFAULT 0,
  ADD COLUMN "canCreatePrivateStories" boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT "Account_balance_nonnegative" CHECK ("availableChapters" >= 0 AND "reservedChapters" BETWEEN 0 AND 1);

CREATE TABLE "GenerationOperation" (
  id uuid PRIMARY KEY,
  "accountId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT,
  "requestKey" uuid NOT NULL,
  "draftId" uuid NOT NULL,
  "draftRevision" integer NOT NULL CHECK ("draftRevision" > 0),
  input jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseUntil" timestamptz(3),
  "completedAt" timestamptz(3),
  failure text,
  CONSTRAINT "GenerationOperation_state" CHECK (
    (status = 'queued' AND "leaseUntil" IS NULL AND "completedAt" IS NULL AND failure IS NULL) OR
    (status = 'running' AND "leaseUntil" IS NOT NULL AND "completedAt" IS NULL AND failure IS NULL) OR
    (status = 'succeeded' AND "completedAt" IS NOT NULL AND failure IS NULL) OR
    (status = 'failed' AND "completedAt" IS NOT NULL AND failure IS NOT NULL AND failure IN ('GENERATION_FAILED', 'WORKER_INTERRUPTED', 'ACCOUNT_BLOCKED'))
  ),
  UNIQUE ("accountId", "requestKey"),
  UNIQUE (id, "accountId")
);
CREATE INDEX "GenerationOperation_status_leaseUntil_idx" ON "GenerationOperation"(status, "leaseUntil");
CREATE UNIQUE INDEX "GenerationOperation_one_active_account" ON "GenerationOperation"("accountId") WHERE status IN ('queued', 'running');

CREATE TABLE "CreationDraft" (
  "accountId" uuid PRIMARY KEY REFERENCES "Account"(id) ON DELETE RESTRICT,
  id uuid NOT NULL UNIQUE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  "saveKey" uuid NOT NULL,
  input jsonb NOT NULL,
  "operationId" uuid UNIQUE,
  FOREIGN KEY ("operationId", "accountId") REFERENCES "GenerationOperation"(id, "accountId") ON DELETE RESTRICT,
  UNIQUE ("operationId", "accountId")
);
CREATE TABLE "ChapterLedger" (
  id uuid PRIMARY KEY,
  "accountId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT,
  "grantKey" text,
  "operationId" uuid,
  kind text NOT NULL,
  "availableDelta" integer NOT NULL,
  "reservedDelta" integer NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("operationId", "accountId") REFERENCES "GenerationOperation"(id, "accountId") ON DELETE RESTRICT,
  UNIQUE ("accountId", "grantKey"),
  UNIQUE ("operationId", kind),
  CONSTRAINT "ChapterLedger_entry" CHECK (
    (kind = 'grant' AND "grantKey" IS NOT NULL AND "operationId" IS NULL AND "availableDelta" > 0 AND "reservedDelta" = 0) OR
    (kind = 'reserve' AND "grantKey" IS NULL AND "operationId" IS NOT NULL AND "availableDelta" = -1 AND "reservedDelta" = 1) OR
    (kind = 'capture' AND "grantKey" IS NULL AND "operationId" IS NOT NULL AND "availableDelta" = 0 AND "reservedDelta" = -1) OR
    (kind = 'release' AND "grantKey" IS NULL AND "operationId" IS NOT NULL AND "availableDelta" = 1 AND "reservedDelta" = -1)
  )
);
CREATE TABLE "Story" (
  id uuid PRIMARY KEY,
  "accountId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT,
  "operationId" uuid NOT NULL UNIQUE,
  input jsonb NOT NULL,
  published boolean NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("operationId", "accountId") REFERENCES "GenerationOperation"(id, "accountId") ON DELETE RESTRICT,
  UNIQUE ("operationId", "accountId")
);
CREATE TABLE "Chapter" (
  id uuid PRIMARY KEY,
  "storyId" uuid NOT NULL REFERENCES "Story"(id) ON DELETE RESTRICT,
  number integer NOT NULL CHECK (number > 0),
  text text NOT NULL CHECK (length(btrim(text)) > 0),
  UNIQUE ("storyId", number)
);

-- Последующий код не может переписать вход принятого действия или оживить завершённое.
CREATE FUNCTION protect_generation_operation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW."accountId" <> OLD."accountId" OR NEW."requestKey" <> OLD."requestKey"
    OR NEW."draftId" <> OLD."draftId" OR NEW."draftRevision" <> OLD."draftRevision" OR NEW.input <> OLD.input
    OR NEW."createdAt" <> OLD."createdAt"
    OR OLD.status IN ('succeeded', 'failed') THEN
    RAISE EXCEPTION 'Immutable generation operation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "GenerationOperation_immutable" BEFORE UPDATE ON "GenerationOperation"
FOR EACH ROW EXECUTE FUNCTION protect_generation_operation();

CREATE FUNCTION protect_chapter_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Append-only chapter ledger';
END;
$$;
CREATE TRIGGER "ChapterLedger_append_only" BEFORE UPDATE OR DELETE ON "ChapterLedger"
FOR EACH ROW EXECUTE FUNCTION protect_chapter_ledger();

-- Проверяем итог транзакции, а не промежуточный порядок insert/update.
CREATE FUNCTION check_authoring_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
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
    SELECT 1 FROM "GenerationOperation" o WHERE o."accountId" = owner_id AND
      ((o.status = 'succeeded') <> EXISTS (SELECT 1 FROM "Story" s JOIN "Chapter" c ON c."storyId" = s.id AND c.number = 1 WHERE s."operationId" = o.id))
  ) THEN RAISE EXCEPTION 'Inconsistent generation result'; END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER "Account_authoring_consistency" AFTER UPDATE ON "Account"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_authoring_consistency();
CREATE CONSTRAINT TRIGGER "GenerationOperation_consistency" AFTER INSERT OR UPDATE ON "GenerationOperation"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_authoring_consistency();
CREATE CONSTRAINT TRIGGER "ChapterLedger_consistency" AFTER INSERT ON "ChapterLedger"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_authoring_consistency();

COMMIT;
