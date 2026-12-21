BEGIN;
ALTER TABLE "WorkerSignal" ADD COLUMN "aiProof" text;
ALTER TABLE "AiCall" ADD COLUMN checks int NOT NULL DEFAULT 0,
  ADD COLUMN "checkedCost" timestamptz(3);
CREATE INDEX ai_cost_due ON "AiCall"(ended)
  WHERE status='unknown' AND actual IS NULL AND external IS NOT NULL AND checks<3;
COMMIT;
