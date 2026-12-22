ALTER TABLE "AccountAccess"
  ADD COLUMN "canReveal" boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT reveal_admin_only CHECK (NOT "canReveal" OR role = 'admin');
