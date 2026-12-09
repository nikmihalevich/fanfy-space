import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appVersion, buildIdentity } from './version';

beforeEach(() => {
  vi.stubEnv('FNF_APP_VERSION', '2.3.4');
  vi.stubEnv('FNF_COMMIT_SHA', 'a'.repeat(40));
  vi.stubEnv('FNF_STAGE_DEMOS', '0');
  vi.stubEnv('NODE_ENV', 'production');
});
afterEach(() => vi.unstubAllEnvs());

describe('версия приложения', () => {
  it('показывает базовый номер в обычном production', () => {
    expect(appVersion()).toBe('2.3.4');
  });

  it('отмечает stage как разработку даже в production-режиме Next.js', () => {
    vi.stubEnv('FNF_STAGE_DEMOS', '1');
    expect(appVersion()).toBe('2.3.4-dev');
  });

  it('отмечает локальный dev и не приписывает ему точность commit', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(appVersion()).toBe('2.3.4-dev');
    expect(buildIdentity()).toEqual({ kind: 'local' });
  });

  it('сохраняет полный SHA и показывает короткий идентификатор сборки', () => {
    expect(buildIdentity()).toEqual({
      kind: 'commit',
      commit: 'a'.repeat(40),
      shortCommit: 'aaaaaaa',
    });
  });

  it('не выводит некорректные метаданные сборки', () => {
    for (const value of [undefined, '', '<secret>', '1.2', '1.2.3-dev']) {
      vi.stubEnv('FNF_APP_VERSION', value);
      vi.stubEnv('FNF_COMMIT_SHA', value);
      expect(appVersion()).toBe('unknown');
      expect(buildIdentity()).toEqual({ kind: 'unknown' });
    }
  });
});
