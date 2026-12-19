CREATE TABLE "WorkerSignal" (
  minute timestamptz(3) PRIMARY KEY,
  seen timestamptz(3) NOT NULL,
  enabled boolean NOT NULL
);
CREATE INDEX generation_completed ON "GenerationOperation" ("completedAt");
CREATE INDEX generation_account_time ON "GenerationOperation" ("accountId","createdAt");
