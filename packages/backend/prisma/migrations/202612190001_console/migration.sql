BEGIN;
ALTER TABLE "Account" ADD COLUMN "adminRevision" integer NOT NULL DEFAULT 1;
CREATE FUNCTION bump_account_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."adminRevision" := OLD."adminRevision" + 1;
  RETURN NEW;
END;
$$;
CREATE TRIGGER account_revision BEFORE UPDATE ON "Account"
FOR EACH ROW EXECUTE FUNCTION bump_account_revision();
ALTER TABLE "Story" ADD COLUMN "withdrawnAt" timestamptz(3),
  ADD CHECK ("withdrawnAt" IS NULL OR NOT published);
ALTER TABLE "AdminAction" ADD COLUMN reason text, ADD COLUMN difference text;
ALTER TABLE "ChapterLedger" DROP CONSTRAINT "ChapterLedger_entry",
  ADD CONSTRAINT "ChapterLedger_entry" CHECK (
    (kind = 'adjust' AND "grantKey" IS NOT NULL AND "operationId" IS NULL AND "availableDelta" <> 0 AND "reservedDelta" = 0) OR
    (kind = 'grant' AND "grantKey" IS NOT NULL AND "operationId" IS NULL AND "availableDelta" > 0 AND "reservedDelta" = 0) OR
    (kind = 'reserve' AND "grantKey" IS NULL AND "operationId" IS NOT NULL AND "availableDelta" = -1 AND "reservedDelta" = 1) OR
    (kind = 'capture' AND "grantKey" IS NULL AND "operationId" IS NOT NULL AND "availableDelta" = 0 AND "reservedDelta" = -1) OR
    (kind = 'release' AND "grantKey" IS NULL AND "operationId" IS NOT NULL AND "availableDelta" = 1 AND "reservedDelta" = -1)
  );
CREATE TABLE "AiRevision" (
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  scope text NOT NULL, revision integer NOT NULL, payload jsonb NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY(scope,revision)
);
CREATE TRIGGER immutable_revision BEFORE UPDATE OR DELETE ON "AiRevision"
FOR EACH ROW EXECUTE FUNCTION protect_chapter_ledger();
CREATE INDEX account_recent ON "Account" ("createdAt",id);
CREATE INDEX story_recent ON "Story" ("createdAt",id);
CREATE INDEX generation_recent ON "GenerationOperation" ("createdAt",id);
CREATE INDEX audit_recent ON "AdminAction" ("createdAt",id);
CREATE INDEX ledger_recent ON "ChapterLedger" ("accountId","createdAt",id);
COMMIT;
