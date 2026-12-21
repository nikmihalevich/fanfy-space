BEGIN;
CREATE TABLE "AiProvider" (
  id text PRIMARY KEY CHECK(id IN ('openrouter','polza')),
  sealed text, suffix text, paused boolean NOT NULL DEFAULT false,
  removing boolean NOT NULL DEFAULT false, issue text, balance text,
  synced timestamptz(3), checked timestamptz(3),
  monthly bigint NOT NULL DEFAULT 0, single bigint NOT NULL DEFAULT 0,
  sandbox bigint NOT NULL DEFAULT 0, parallel int NOT NULL DEFAULT 1,
  background int NOT NULL DEFAULT 1,
  CHECK(single BETWEEN 0 AND monthly AND sandbox BETWEEN 0 AND monthly),
  CHECK(parallel BETWEEN 1 AND 32 AND background BETWEEN 1 AND parallel)
);
INSERT INTO "AiProvider"(id) VALUES ('openrouter'),('polza');
CREATE TABLE "AiModel" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL REFERENCES "AiProvider"(id) ON UPDATE CASCADE,
  remote text NOT NULL, info jsonb NOT NULL,
  available boolean NOT NULL DEFAULT true, chosen boolean NOT NULL DEFAULT false,
  scenarios text[] NOT NULL DEFAULT ARRAY[]::text[],
  CHECK(chosen OR cardinality(scenarios)=0), UNIQUE(provider,remote)
);
CREATE TABLE "AiCall" (
  id uuid PRIMARY KEY, "modelId" uuid NOT NULL REFERENCES "AiModel"(id) ON UPDATE CASCADE,
  provider text NOT NULL, currency text NOT NULL, sandbox boolean NOT NULL,
  background boolean NOT NULL, snapshot jsonb NOT NULL,
  ceiling bigint NOT NULL CHECK(ceiling>=0), actual bigint CHECK(actual>=0),
  status text NOT NULL CHECK(status IN ('queued','running','unknown','failed','succeeded','cancelled')),
  error text, "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  sent timestamptz(3), deadline timestamptz(3), ended timestamptz(3),
  input int, output int, external text, result text,
  CHECK((provider='openrouter' AND currency='USD') OR (provider='polza' AND currency='RUB')),
  CHECK(result IS NULL OR sandbox)
);
CREATE INDEX "AiCall_provider_createdAt_idx" ON "AiCall"(provider,"createdAt");
CREATE INDEX "AiCall_status_createdAt_idx" ON "AiCall"(status,"createdAt");
COMMIT;
