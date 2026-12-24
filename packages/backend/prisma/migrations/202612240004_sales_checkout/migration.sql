-- Старые заказы нельзя завершить через имитацию. Снимок защищён sales_order_guard.
ALTER TABLE "SalesOrder" ADD COLUMN "testRequest" jsonb
  CHECK ("testRequest" IS NULL OR jsonb_typeof("testRequest") = 'object');
CREATE UNIQUE INDEX one_pending_test_order ON "SalesOrder" ("accountId")
  WHERE status='pending' AND "testRequest" IS NOT NULL;
