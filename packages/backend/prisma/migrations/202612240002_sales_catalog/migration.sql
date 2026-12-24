BEGIN;
CREATE TABLE "SalesCurrency" (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  "precision" integer NOT NULL CHECK ("precision" BETWEEN 0 AND 4),
  enabled boolean NOT NULL,
  preferred boolean NOT NULL CHECK (NOT preferred OR enabled),
  regions text[] NOT NULL,
  position integer NOT NULL CHECK (position >= 0)
);
CREATE UNIQUE INDEX sales_default_currency ON "SalesCurrency"(preferred) WHERE preferred;
INSERT INTO "SalesCurrency" VALUES
  ('RUB',2,true,true,'{RU}',0),('USD',2,true,false,'{US}',1),('EUR',2,true,false,'{DE,ES,FR,IT,PT}',2);

CREATE TABLE "SalesPackage" (
  id uuid PRIMARY KEY,
  chapters integer NOT NULL CHECK (chapters BETWEEN 1 AND 1000000),
  titles jsonb NOT NULL CHECK (jsonb_typeof(titles)='object'),
  status text NOT NULL CHECK (status IN ('hidden','visible','archived')),
  recommended boolean NOT NULL CHECK (NOT recommended OR status='visible'),
  position integer NOT NULL CHECK (position >= 0),
  image bytea CHECK (octet_length(image) BETWEEN 30 AND 153600)
);
CREATE UNIQUE INDEX sales_recommended ON "SalesPackage"(recommended) WHERE recommended;
INSERT INTO "SalesPackage" (id,chapters,titles,status,recommended,position)
SELECT gen_random_uuid(), n, jsonb_build_object('ru',title), 'hidden',false,pos
FROM (VALUES (5,'Пролог',0),(20,'Рассказ',1),(40,'Роман',2),(80,'Сага',3)) AS examples(n,title,pos);

CREATE TABLE "SalesPrice" (
  "packageId" uuid NOT NULL REFERENCES "SalesPackage"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  currency text NOT NULL REFERENCES "SalesCurrency"(code) ON DELETE RESTRICT ON UPDATE CASCADE,
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 999999999999999999),
  PRIMARY KEY ("packageId",currency)
);
-- Старые снимки могли быть созданы до появления каталога.
ALTER TABLE "SalesOrder" ADD CONSTRAINT "SalesOrder_packageId_fkey"
  FOREIGN KEY ("packageId") REFERENCES "SalesPackage"(id) ON DELETE RESTRICT ON UPDATE RESTRICT NOT VALID;
COMMIT;
