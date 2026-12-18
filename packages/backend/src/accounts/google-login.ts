import { Inject, Injectable } from '@nestjs/common';
import * as oidc from 'openid-client';
import { InfrastructureService } from '../infrastructure/infrastructure.service.js';
import { SessionService } from './session-service.js';
import { readSessionConfiguration } from './session-configuration.js';
import { hashSecret, newSecret, secretPattern } from './session-secrets.js';
import { AccessError } from './access-error.js';

function googleClient() {
  if (process.env.FNF_GOOGLE_OAUTH_ENABLED !== '1') return null;
  const { FNF_GOOGLE_CLIENT_ID: id, FNF_GOOGLE_CLIENT_SECRET: secret } =
    process.env;
  if (!id?.trim() || !secret?.trim() || process.env.FNF_SERVER_MODE !== 'stage')
    throw new Error('Вход Google требует настройки Stage и ключей клиента.');
  return createGoogleClient(id, secret);
}

export function createGoogleClient(id: string, secret: string) {
  const client = new oidc.Configuration(
    {
      issuer: 'https://accounts.google.com',
      authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      token_endpoint: 'https://oauth2.googleapis.com/token',
      jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
    },
    id,
    { client_secret: secret, id_token_signed_response_alg: 'RS256' },
  );
  client.timeout = 5;
  oidc.enableNonRepudiationChecks(client);
  return client;
}

const invalid = () => new AccessError('INVALID_REQUEST', 400);
const welcomeChapters = 10;

@Injectable()
export class GoogleLogin {
  private readonly client = googleClient();
  private readonly origin = readSessionConfiguration().webOrigin;
  private readonly callback = `${this.origin}/api/auth/google/callback/`;
  private starts: number[] = [];

  constructor(
    @Inject(InfrastructureService)
    private readonly infrastructure: InfrastructureService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  async start(returnTo: string) {
    if (!this.client) throw new AccessError('INVALID_REQUEST', 404);
    const now = Date.now();
    this.starts = this.starts.filter((time) => time > now - 60000);
    if (this.starts.length >= 60) throw new AccessError('INVALID_REQUEST', 429);
    this.starts.push(now);
    if (
      !returnTo.startsWith('/') ||
      returnTo.startsWith('//') ||
      /\\/.test(returnTo)
    )
      throw invalid();
    const target = new URL(returnTo, this.origin);
    if (
      target.origin !== this.origin ||
      /^\/(?:api|dev|_next)(?:\/|$)/i.test(target.pathname)
    )
      throw invalid();
    const state = newSecret(),
      browser = newSecret(),
      nonce = newSecret(),
      verifier = oidc.randomPKCECodeVerifier();
    const url = oidc.buildAuthorizationUrl(this.client, {
      redirect_uri: this.callback,
      scope: 'openid email',
      response_type: 'code',
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    });
    const db = this.infrastructure.database;
    await db.oAuthAttempt.deleteMany({
      where: { expiresAt: { lte: new Date(now) } },
    });
    await db.oAuthAttempt.create({
      data: {
        stateHash: hashSecret(state),
        browserHash: hashSecret(browser),
        nonce,
        verifier,
        returnTo: target.href,
        expiresAt: new Date(now + 600000),
      },
    });
    return { url: url.href, browser };
  }

  async finish(query: string, browser: string, previous: string | null) {
    if (!this.client || !secretPattern.test(browser)) throw invalid();
    const url = new URL(this.callback);
    url.search = query;
    const states = url.searchParams.getAll('state');
    const state = states[0];
    if (states.length !== 1 || !state || !secretPattern.test(state))
      throw invalid();
    const db = this.infrastructure.database;
    // DELETE RETURNING допускает только один обмен даже при параллельных callback.
    const [attempt] = await db.$queryRaw<
      { nonce: string; verifier: string; returnTo: string }[]
    >`
      DELETE FROM "OAuthAttempt" WHERE "stateHash"=${hashSecret(state)}
      AND "browserHash"=${hashSecret(browser)} AND "expiresAt">NOW()
      RETURNING nonce,verifier,"returnTo"`;
    if (!attempt) throw invalid();
    const tokens = await oidc.authorizationCodeGrant(this.client, url, {
      expectedState: state,
      expectedNonce: attempt.nonce,
      pkceCodeVerifier: attempt.verifier,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (
      !claims?.sub ||
      typeof claims.email !== 'string' ||
      !claims.email ||
      claims.email.length > 320 ||
      typeof claims.email_verified !== 'boolean' ||
      (claims.azp !== undefined &&
        claims.azp !== this.client.clientMetadata().client_id)
    )
      throw invalid();
    const identity = { provider: 'google', providerSubject: claims.sub };
    const profile = {
      email: claims.email,
      emailVerified: claims.email_verified,
    };
    const session = await db.$transaction(async (tx) => {
      // Блокируем и отсутствующую привязку на время первого начисления.
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`google:${claims.sub}`},0))`;
      const where = { provider_providerSubject: identity };
      const existing = await tx.authIdentity.findUnique({ where });
      const accountId =
        existing?.accountId ??
        (
          await tx.account.create({
            data: {
              availableChapters: welcomeChapters,
              access: { create: { role: 'user' } },
              identities: { create: { ...identity, ...profile } },
              ledger: {
                create: {
                  kind: 'grant',
                  grantKey: 'welcome',
                  availableDelta: welcomeChapters,
                  reservedDelta: 0,
                },
              },
            },
          })
        ).id;
      const issued = await this.sessions.issue(tx, accountId);
      if (existing) await tx.authIdentity.update({ where, data: profile });
      if (previous)
        await tx.session.updateMany({
          where: { tokenHash: hashSecret(previous), revokedAt: null },
          data: { revokedAt: new Date() },
        });
      return issued;
    });
    return { secret: session.secret, returnTo: attempt.returnTo };
  }
}
