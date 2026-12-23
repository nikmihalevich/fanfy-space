'use client';

import Link from 'next/link';
import { useLocaleSettings } from '@/shared/lib/i18n';
import { LanguageSwitcher } from '@/features/language-switcher';
import { ThemeToggle } from '@/features/theme-toggle';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { useCreationWorkspace } from '../model/use-creation-workspace';
import { CreationFields } from './creation-fields';

const saveMessages = {
  saved: 'Сохранено',
  dirty: 'Ожидает сохранения',
  saving: 'Сохраняем',
  failed: 'Не удалось сохранить',
  conflict: 'Есть другая версия черновика',
};
export function FirstChapterPanel() {
  const { locale } = useLocaleSettings();
  const model = useCreationWorkspace(locale);
  const { workspace, input, visible, locked, busy } = model;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <Notice>
        Это проверочный экран настоящего backend. Worker возвращает
        подготовленный текст, а не вызывает ИИ. Сохранение формы, книги и
        баланса настоящее. Основной авторский путь доступен в «Моих историях».
      </Notice>
      {model.message && (
        <Notice role="alert" tone="danger">
          {model.message}
        </Notice>
      )}
      {!visible ? (
        <section className="space-y-3">
          <p role="status">
            {model.anonymous
              ? 'Нужен вход. Данные прежнего аккаунта скрыты.'
              : 'Личные данные скрыты до проверки сессии.'}
          </p>
          <Link
            href="/dev/login/"
            className={buttonVariants({ variant: 'outline' })}
          >
            Страница входа
          </Link>
          <Button variant="outline" onClick={() => void model.refresh()}>
            Проверить доступ
          </Button>
        </section>
      ) : (
        workspace && (
          <>
            <section aria-label="Аккаунт и баланс" className="space-y-2">
              <p className="text-sm break-all">
                Аккаунт: {workspace.accountId}
              </p>
              <p>
                Доступно глав: {workspace.balance.availableChapters}.
                Зарезервировано: {workspace.balance.reservedChapters}.
              </p>
            </section>
            {model.backup && (
              <Notice>
                На этом устройстве есть другой черновик. Если восстановить его,
                он заменит данные в форме и сохранится автоматически.
                <Button
                  variant="outline"
                  disabled={locked}
                  onClick={model.restoreBackup}
                >
                  Восстановить черновик
                </Button>
              </Notice>
            )}
            {model.pendingStart && (
              <Notice role="status">
                Если запрос уже принят, покажем статус. Если нет, начнём
                создавать первую главу. Дважды за неё не спишем.
                <Button disabled={busy} onClick={() => void model.start(true)}>
                  Повторить запрос за 1 главу
                </Button>
              </Notice>
            )}
            {workspace.operation && (
              <section
                aria-label="Операция"
                className="space-y-3 rounded-lg border border-border p-4"
              >
                <p className="text-sm break-all">
                  Операция: {workspace.operation.id}
                </p>
                <p role="status">
                  {workspace.operation.status === 'queued'
                    ? 'Первая глава ожидает worker. Можно закрыть вкладку.'
                    : workspace.operation.status === 'running'
                      ? 'Готовим первую главу.'
                      : workspace.operation.status === 'succeeded'
                        ? 'Книга и первая глава сохранены. Одна глава баланса списана.'
                        : 'Первая глава не создана. Резерв возвращён, ввод сохранён.'}
                </p>
                {workspace.operation.status === 'succeeded' && (
                  <Button disabled={busy} onClick={() => void model.newDraft()}>
                    Начать другую историю
                  </Button>
                )}
              </section>
            )}
            {model.story && (
              <article
                aria-label="Сохранённая первая глава"
                className="space-y-4 rounded-lg border border-border p-5"
              >
                <h2 className="text-2xl font-medium">
                  {model.story.input.title}
                </h2>
                <p>
                  {model.story.published
                    ? 'Публичная история.'
                    : 'Приватная история.'}
                </p>
                <p className="whitespace-pre-wrap">
                  {model.story.chapter.text}
                </p>
              </article>
            )}
            <form
              className="space-y-6"
              aria-label="Создание первой главы"
              onSubmit={(event) => {
                event.preventDefault();
                void model.start();
              }}
            >
              <CreationFields
                input={input}
                change={model.change}
                disabled={locked || busy}
                canCreatePrivateStories={workspace.canCreatePrivateStories}
              />
              <p role="status" aria-label="Сохранение черновика">
                {workspace.draft || model.saveState !== 'saved'
                  ? saveMessages[model.saveState]
                  : 'Новая форма ещё не сохранена'}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="submit"
                  disabled={
                    locked ||
                    busy ||
                    model.saveState !== 'saved' ||
                    !workspace.draft
                  }
                >
                  Создать первую главу
                </Button>
                {(model.saveState === 'failed' ||
                  model.saveState === 'conflict') && (
                  <>
                    {model.saveState === 'failed' && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={locked || busy}
                        onClick={() => void model.save(true)}
                      >
                        Повторить сохранение
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={model.loadServer}
                    >
                      Открыть сохранённую версию
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void model.refresh()}
                >
                  Обновить состояние
                </Button>
              </div>
            </form>
          </>
        )
      )}
    </div>
  );
}
