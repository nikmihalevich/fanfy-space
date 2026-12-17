BEGIN;

CREATE TABLE "Account" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blockedAt" TIMESTAMPTZ(3),
    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    CONSTRAINT "Session_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Session_expiry_check" CHECK ("expiresAt" > "createdAt"),
    CONSTRAINT "Session_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");
CREATE INDEX "Session_accountId_idx" ON "Session"("accountId");
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- Снятие блокировки не должно оживлять прежние ключи; выдача берёт тот же row lock.
CREATE FUNCTION revoke_sessions_on_account_block() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."blockedAt" IS NOT NULL AND OLD."blockedAt" IS NULL THEN
        UPDATE "Session" SET "revokedAt" = clock_timestamp()
        WHERE "accountId" = NEW.id AND "revokedAt" IS NULL;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "Account_revoke_sessions_on_block"
AFTER UPDATE OF "blockedAt" ON "Account"
FOR EACH ROW EXECUTE FUNCTION revoke_sessions_on_account_block();

CREATE TABLE "DevLoginIdentity" (
    "id" TEXT NOT NULL,
    "accountId" UUID NOT NULL,
    CONSTRAINT "DevLoginIdentity_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DevLoginIdentity_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DevLoginIdentity_accountId_key" ON "DevLoginIdentity"("accountId");

CREATE TABLE "DevLoginTicket" (
    "tokenHash" CHAR(64) NOT NULL,
    "accountId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    CONSTRAINT "DevLoginTicket_pkey" PRIMARY KEY ("tokenHash"),
    CONSTRAINT "DevLoginTicket_expiry_check" CHECK ("expiresAt" > "createdAt"),
    CONSTRAINT "DevLoginTicket_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "DevLoginTicket_expiresAt_idx" ON "DevLoginTicket"("expiresAt");

COMMIT;
