import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildCommit, demosEnabled } from './build';

afterEach(() => vi.unstubAllEnvs());

describe('настройки сборки', () => {
  it.each(['production', 'test'])(
    'не открывает демо в %s даже с устаревшим stage-флагом',
    (mode) => {
      vi.stubEnv('NODE_ENV', mode);
      vi.stubEnv('FNF_STAGE_DEMOS', '1');
      expect(demosEnabled()).toBe(false);
    },
  );

  it('включает демо только в локальной разработке', () => {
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
