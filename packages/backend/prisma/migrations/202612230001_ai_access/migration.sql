ALTER TABLE "AccountAccess" ADD COLUMN "aiTester" boolean NOT NULL DEFAULT false;

-- Сохраняем аудиторию ранее включённой генерации. Новые установки закрыты.
INSERT INTO "AiWork" (id, content, updated)
SELECT 'audience', '"all"'::jsonb, now()
WHERE EXISTS (SELECT FROM "AiWork" WHERE id = 'activation');
