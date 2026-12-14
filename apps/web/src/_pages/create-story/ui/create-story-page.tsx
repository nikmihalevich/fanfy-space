'use client';

import { ArrowLeft, BookOpen, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';
import {
  CreationFields,
  CreationMessage,
  CreationPublication,
  useCreationWorkspace,
} from '@/features/creation-workspace';
import { AccountAccess } from '@/features/account-access';
import { commonCopy, useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { useNavigationBlocker } from '@/shared/lib/navigation-guard';
import { Button, buttonVariants } from '@/shared/ui/button';
import { NavigationLink } from '@/shared/ui/navigation-link';
import { Notice } from '@/shared/ui/notice';
import { authoringCopy } from '../config/authoring-copy';

export function CreateStoryPage() {
  const c = useCopy(commonCopy);
  const t = useCopy(authoringCopy);
  const { locale } = useLocaleSettings();
  const model = useCreationWorkspace(locale);
  const router = useRouter();
  const [openingReader, openReader] = useTransition();
  const { workspace, visible, locked } = model;
  const busy = model.busy || openingReader;
  const unprotected =
    model.saveState !== 'saved' && !model.localBackupAvailable;
  useNavigationBlocker(unprotected, t('leave'));
  useEffect(() => {
    if (!unprotected) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unprotected]);
  const operation = workspace?.operation;
  const goToOperation = async () => {
    if (openingReader) return;
    const started = await model.start(Boolean(model.pendingStart), {
      refreshAfterStart: false,
    });
    if (started) {
      openReader(() =>
        router.push(`/stories/creating/?operation=${started.id}`),
      );
    }
  };
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-8 [overflow-wrap:anywhere] sm:px-8 sm:py-12"
    >
      <header className="space-y-3">
        <NavigationLink
          href="/my-stories/"
          className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {c('backMyStories')}
        </NavigationLink>
        <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
          {c('create')}
        </h1>
        <p className="max-w-2xl text-muted-foreground">{t('intro')}</p>
      </header>
      {!visible || !workspace ? (
        <AccountAccess
          status={
            model.anonymous ? 'anonymous' : model.message ? 'error' : 'loading'
          }
          retry={() => void model.refresh()}
        />
      ) : operation && operation.status !== 'failed' ? (
        <section className="space-y-4 rounded-2xl border border-border bg-background p-6">
          <h2 className="text-xl font-medium">{model.input.title}</h2>
          <p>
            {t(operation.status === 'succeeded' ? 'completed' : 'inProgress')}
          </p>
          <NavigationLink
            href={`/stories/creating/?operation=${operation.id}`}
            className={buttonVariants()}
          >
            {t('openReader')}
          </NavigationLink>
          {operation.status === 'succeeded' && (
            <Button
              variant="outline"
              loading={busy}
              onClick={() => void model.newDraft()}
            >
              {t('another')}
            </Button>
          )}
          {model.message && (
            <Notice role="alert">
              <CreationMessage message={model.message} />
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void model.refresh()}
              >
                {t('refresh')}
              </Button>
            </Notice>
          )}
        </section>
      ) : (
        <form
          aria-label={t('form')}
          className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]"
          onSubmit={(event) => {
            event.preventDefault();
            void goToOperation();
          }}
        >
          <div className="min-w-0 space-y-5">
            {model.message && (
              <Notice role="alert" tone="danger">
                <CreationMessage message={model.message} />
              </Notice>
            )}
            {operation?.status === 'failed' && (
              <Notice>{t('generationFailed')}</Notice>
            )}
            {model.backup && (
              <Notice>
                <p>{t('backup')}</p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={locked || busy}
                  onClick={model.restoreBackup}
                >
                  {t('restore')}
                </Button>
              </Notice>
            )}
            {model.pendingStart && !busy && (
              <Notice role="status">
                <p>{t('uncertain')}</p>
                <Button
                  type="button"
                  loading={busy}
                  onClick={() => void goToOperation()}
                >
                  {t('checkAction')}
                </Button>
              </Notice>
            )}
            <CreationFields
              input={model.input}
              change={model.change}
              disabled={locked || busy}
            />
          </div>
          <aside
            className="min-w-0 space-y-5 rounded-2xl border border-border bg-background p-5 lg:sticky lg:top-6"
            aria-label={t('firstChapter')}
          >
            <BookOpen
              aria-hidden="true"
              className="size-5 text-muted-foreground"
            />
            <div className="space-y-2">
              <h2 className="text-lg font-medium">{t('firstChapter')}</h2>
              <p className="text-sm text-muted-foreground">{t('immutable')}</p>
            </div>
            <p role="status" aria-label={t('savingLabel')} className="text-sm">
              {t(
                !workspace.draft && model.saveState === 'saved'
                  ? 'newForm'
                  : model.saveState,
              )}
            </p>
            {(model.saveState === 'failed' ||
              model.saveState === 'conflict') && (
              <div className="space-y-2">
                {model.saveState === 'failed' && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    disabled={locked || busy}
                    onClick={() => void model.save(true)}
                  >
                    {t('retrySave')}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={busy}
                  onClick={model.loadServer}
                >
                  {t('loadServer')}
                </Button>
              </div>
            )}
            <dl className="flex flex-wrap justify-between gap-2 text-sm">
              <dt>{t('available')}</dt>
              <dd className="tabular-nums">
                {workspace.balance.availableChapters}
              </dd>
              {/* <dt>{t('reserved')}</dt>
              <dd className="tabular-nums">
                {workspace.balance.reservedChapters}
              </dd> */}
            </dl>
            <CreationPublication
              input={model.input}
              change={model.change}
              disabled={locked || busy}
              canCreatePrivateStories={workspace.canCreatePrivateStories}
            />
            <Button
              type="submit"
              className="w-full"
              loading={busy}
              leadingIcon={<Sparkles />}
              disabled={
                locked ||
                model.saveState !== 'saved' ||
                !workspace.draft ||
                workspace.balance.availableChapters < 1
              }
            >
              {t(busy ? 'starting' : 'create')}
            </Button>
            <p className="text-sm text-muted-foreground">
              {t(
                workspace.balance.availableChapters < 1 ? 'noBalance' : 'cost',
              )}
            </p>
            {/* <Notice>
              <p className="text-sm">{t('prepared')}</p>
            </Notice> */}
          </aside>
        </form>
      )}
    </main>
  );
}
