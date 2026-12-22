ALTER TABLE "AiProvider"
  ADD COLUMN "reserveMode" TEXT NOT NULL DEFAULT 'standard' CHECK ("reserveMode" IN ('standard','strict')),
  ADD COLUMN strategy TEXT NOT NULL DEFAULT 'economy' CHECK (strategy IN ('economy','balanced','speed')),
  ADD COLUMN markup INTEGER NOT NULL DEFAULT 20 CHECK (markup BETWEEN 0 AND 100);
