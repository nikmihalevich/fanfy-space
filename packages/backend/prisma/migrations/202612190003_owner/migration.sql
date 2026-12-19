BEGIN;
ALTER TABLE "AccountAccess" DROP CONSTRAINT "AccountAccess_role_check",
  ADD CONSTRAINT "AccountAccess_role_check" CHECK (role IN ('user','admin','owner'));
CREATE UNIQUE INDEX single_owner ON "AccountAccess" (role) WHERE role='owner';
COMMIT;
