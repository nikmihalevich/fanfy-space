CREATE TABLE "AuthIdentity" (
  provider TEXT NOT NULL,
  "providerSubject" TEXT NOT NULL,
  "accountId" UUID NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  email TEXT NOT NULL,
  "emailVerified" BOOLEAN NOT NULL,
  PRIMARY KEY (provider, "providerSubject"),
  UNIQUE ("accountId", provider)
);

CREATE TABLE "OAuthAttempt" (
  "stateHash" TEXT PRIMARY KEY,
  "browserHash" TEXT NOT NULL,
  nonce TEXT NOT NULL,
  verifier TEXT NOT NULL,
  "returnTo" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "OAuthAttempt_expiresAt_idx" ON "OAuthAttempt" ("expiresAt");
