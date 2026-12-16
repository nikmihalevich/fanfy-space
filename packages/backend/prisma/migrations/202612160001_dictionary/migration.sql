BEGIN;

CREATE TABLE "AccountAccess" (
  "accountId" uuid PRIMARY KEY REFERENCES "Account"(id) ON DELETE RESTRICT,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))
);
CREATE TABLE "AdminAction" (
  id uuid PRIMARY KEY,
  "actorId" uuid REFERENCES "Account"(id) ON DELETE RESTRICT,
  action text NOT NULL,
  "targetId" uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  "requestKey" uuid NOT NULL UNIQUE,
  fingerprint text NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);

CREATE TYPE "DictionaryKind" AS ENUM ('fandom', 'tag');
CREATE TABLE "DictionaryEntry" (
  id uuid PRIMARY KEY,
  kind "DictionaryKind" NOT NULL,
  slug text NOT NULL CHECK (slug <> ''),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  "publicCount" integer NOT NULL DEFAULT 0 CHECK ("publicCount" >= 0),
  "mergedIntoId" uuid CHECK ("mergedIntoId" <> id),
  UNIQUE (kind, slug),
  UNIQUE (id, kind),
  FOREIGN KEY ("mergedIntoId", kind) REFERENCES "DictionaryEntry"(id, kind) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE FUNCTION protect_dictionary_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.id, OLD.kind, OLD.slug) IS DISTINCT FROM (NEW.id, NEW.kind, NEW.slug) THEN
    RAISE EXCEPTION 'Immutable dictionary identity';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER dictionary_identity BEFORE UPDATE ON "DictionaryEntry"
  FOR EACH ROW EXECUTE FUNCTION protect_dictionary_identity();

CREATE TABLE "DictionaryName" (
  id uuid PRIMARY KEY,
  "entryId" uuid NOT NULL,
  kind "DictionaryKind" NOT NULL,
  role text NOT NULL CHECK (role IN ('main', 'translation', 'alias')),
  locale text CHECK (locale <> ''),
  text text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND CASE WHEN kind = 'tag' THEN 50 ELSE 200 END),
  "exactKey" text NOT NULL CHECK ("exactKey" <> ''),
  "searchKey" text NOT NULL CHECK ("searchKey" <> ''),
  CHECK ((role = 'translation') = (locale IS NOT NULL)),
  UNIQUE ("entryId", locale),
  FOREIGN KEY ("entryId", kind) REFERENCES "DictionaryEntry"(id, kind) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX dictionary_main ON "DictionaryName" ("entryId") WHERE role = 'main';
CREATE UNIQUE INDEX dictionary_alias ON "DictionaryName" ("entryId", "exactKey") WHERE role = 'alias';
CREATE INDEX "DictionaryName_kind_exactKey_idx" ON "DictionaryName" (kind, "exactKey");

CREATE TABLE "TagProposal" (
  id uuid PRIMARY KEY,
  "exactKey" text NOT NULL UNIQUE CHECK ("exactKey" <> ''),
  text text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 50),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  kind "DictionaryKind" NOT NULL DEFAULT 'tag' CHECK (kind = 'tag'),
  "entryId" uuid,
  CHECK ((status = 'approved') = ("entryId" IS NOT NULL)),
  FOREIGN KEY ("entryId", kind) REFERENCES "DictionaryEntry"(id, kind) ON DELETE RESTRICT
);

CREATE TABLE "StoryClassification" (
  "storyId" uuid PRIMARY KEY REFERENCES "Story"(id) ON DELETE RESTRICT,
  "tagRevision" integer NOT NULL DEFAULT 1 CHECK ("tagRevision" > 0)
);
CREATE TABLE "StoryEntry" (
  "storyId" uuid NOT NULL REFERENCES "StoryClassification"("storyId") ON DELETE RESTRICT,
  "entryId" uuid NOT NULL,
  kind "DictionaryKind" NOT NULL,
  PRIMARY KEY ("storyId", "entryId"),
  FOREIGN KEY ("entryId", kind) REFERENCES "DictionaryEntry"(id, kind) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX story_fandom ON "StoryEntry" ("storyId") WHERE kind = 'fandom';
CREATE INDEX "StoryEntry_entryId_storyId_idx" ON "StoryEntry" ("entryId", "storyId");
CREATE TABLE "StoryProposal" (
  "storyId" uuid NOT NULL REFERENCES "StoryClassification"("storyId") ON DELETE RESTRICT,
  "proposalId" uuid NOT NULL REFERENCES "TagProposal"(id) ON DELETE RESTRICT,
  PRIMARY KEY ("storyId", "proposalId")
);
CREATE INDEX "StoryProposal_proposalId_storyId_idx" ON "StoryProposal" ("proposalId", "storyId");
CREATE TABLE "LanguageCount" (
  language text PRIMARY KEY,
  "publicCount" integer NOT NULL DEFAULT 0 CHECK ("publicCount" >= 0)
);

COMMIT;
