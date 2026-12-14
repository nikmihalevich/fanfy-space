import { appVersion, buildIdentity } from '@/shared/config';
import { Text } from '@/shared/lib/i18n';
import { footerCopy } from '../config/messages';

export function BuildVersion() {
  const build = buildIdentity();
  return (
    <p className="flex flex-wrap gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span>
        <Text catalog={footerCopy} id="version" />{' '}
        <span className="font-mono">{appVersion()}</span>
      </span>
      <span aria-hidden="true">{' · '}</span>
      <span>
        {build.kind === 'commit' ? (
          <>
            <Text catalog={footerCopy} id="build" />{' '}
            <span className="font-mono" title={build.commit}>
              {build.shortCommit}
            </span>
          </>
        ) : (
          <Text
            catalog={footerCopy}
            id={build.kind === 'local' ? 'local' : 'unknown'}
          />
        )}
      </span>
    </p>
  );
}
