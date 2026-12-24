BEGIN;
ALTER TABLE "SalesPackage" DROP CONSTRAINT "SalesPackage_status_check",
  ADD CHECK(status IN ('hidden','visible','special','archived'));
CREATE TABLE "SalesOffer" (
  id uuid PRIMARY KEY,
  code text UNIQUE CHECK(code ~ '^[A-Z0-9_-]{3,40}$'),
  revision integer NOT NULL CHECK(revision > 0),
  rules jsonb NOT NULL CHECK(jsonb_typeof(rules)='object' AND rules ? 'code' AND (rules->>'code') IS NOT DISTINCT FROM code)
);
ALTER TABLE "SalesOrder" ADD UNIQUE(id,"accountId");
-- Резерв и использование определяются статусом связанного заказа.
CREATE TABLE "SalesUse" (
  id uuid PRIMARY KEY,
  "accountId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "offerId" uuid NOT NULL REFERENCES "SalesOffer"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "orderId" uuid,
  "requestKey" uuid,
  revision integer NOT NULL CHECK(revision > 0),
  rules jsonb NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY ("orderId","accountId") REFERENCES "SalesOrder"(id,"accountId") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("accountId","requestKey"),
  UNIQUE ("offerId","orderId"),
  CHECK (("orderId" IS NULL) = ("requestKey" IS NOT NULL)),
  CHECK (rules ? 'kind' AND ("orderId" IS NULL) = (rules->>'kind'='free'))
);
COMMIT;
