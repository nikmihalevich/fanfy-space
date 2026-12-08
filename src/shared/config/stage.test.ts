import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildCommit, demosEnabled } from './stage';

afterEach(() => vi.unstubAllEnvs());

describe('stage build settings', () => {
  it('не включает демо в обычном production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    for (const value of [undefined, '', '0', 'true']) {
      vi.stubEnv('FNF_STAGE_DEMOS', value);
      expect(demosEnabled()).toBe(false);
    }
  });

  it('включает демо только явным флагом или в разработке', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FNF_STAGE_DEMOS', '1');
    expect(demosEnabled()).toBe(true);
    vi.stubEnv('FNF_STAGE_DEMOS', '0');
    vi.stubEnv('NODE_ENV', 'development');
    expect(demosEnabled()).toBe(true);
  });

  it('не выводит произвольную строку вместо commit', () => {
    vi.stubEnv('FNF_COMMIT_SHA', '<secret>');
    expect(buildCommit()).toBe('unknown');
    vi.stubEnv('FNF_COMMIT_SHA', 'a'.repeat(40));
    expect(buildCommit()).toBe('a'.repeat(40));
  });
});
