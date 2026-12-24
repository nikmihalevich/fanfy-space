BEGIN;
ALTER TABLE "AccountAccess" ADD COLUMN "salesTester" boolean NOT NULL DEFAULT false;

CREATE TABLE "SalesSettings" (
  id uuid PRIMARY KEY CHECK (id = '62e910ab-9c05-4d16-b28e-cdec9b39a183'),
  mode text NOT NULL DEFAULT 'off' CHECK (mode IN ('off','testing','all')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
);
INSERT INTO "SalesSettings" (id) VALUES ('62e910ab-9c05-4d16-b28e-cdec9b39a183');

-- Снимок условий не зависит от последующего редактирования каталога.
CREATE TABLE "SalesOrder" (
  id uuid PRIMARY KEY,
  "accountId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestKey" uuid NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled','declined')),
  "settledAt" timestamptz(3),
  "packageId" uuid NOT NULL,
  title text,
  chapters integer NOT NULL CHECK (chapters > 0),
  bonus integer NOT NULL DEFAULT 0 CHECK (bonus >= 0 AND bonus <= 2147483647 - chapters),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  "precision" integer NOT NULL CHECK ("precision" BETWEEN 0 AND 4),
  price bigint NOT NULL CHECK (price > 0),
  discount bigint NOT NULL DEFAULT 0 CHECK (discount >= 0 AND discount <= price),
  CHECK ((status = 'pending') = ("settledAt" IS NULL)),
  CHECK ("settledAt" >= "createdAt"),
  UNIQUE ("accountId","requestKey")
);
CREATE INDEX sales_account_status ON "SalesOrder" ("accountId",status,"createdAt");

CREATE FUNCTION protect_sales_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.status <> 'pending' OR
     (to_jsonb(NEW) - ARRAY['status','settledAt']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['status','settledAt']) THEN
    RAISE EXCEPTION 'Immutable sales order';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sales_order_guard BEFORE UPDATE OR DELETE ON "SalesOrder"
FOR EACH ROW EXECUTE FUNCTION protect_sales_order();
COMMIT;
