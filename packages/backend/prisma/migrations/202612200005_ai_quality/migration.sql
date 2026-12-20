ALTER TABLE "AiCall" ADD COLUMN "sealedExpense" text;
ALTER TABLE "GenerationOperation" ADD COLUMN "aiReason" text;
CREATE INDEX "AiCall_test_history" ON "AiCall" ("createdAt" DESC, id DESC) WHERE sandbox AND test IS NOT NULL;
CREATE INDEX "AiWork_test_index" ON "AiWork" (updated DESC, id) WHERE id LIKE 'test:%';
