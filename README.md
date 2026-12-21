# Fanfy Space

Новый Fanfy на Next.js и NestJS: создание историй с помощью LLM и чтение
публичных книг. Один репозиторий, npm workspaces и один `package-lock.json`.

## Текущее состояние

- [AI-студия владельца](docs/ai-studio.md): `/admin/providers/`, каталог
  OpenRouter и Polza.ai, бюджеты, сценарии, редактор, тестовые книги и журнал.
  Нужны миграции по `202612200005_ai_quality` включительно. Внешняя генерация
  выключена по умолчанию. Владелец включает её отдельно после проверки.

- Закрытый [Stage в Dokploy](docs/dokploy-stage.md): Web, API и Worker из одного Dockerfile, отдельная постоянная PostgreSQL 17. Запуск вручную.

- Готовы frontend-каркас, библиотека, читалка, «Мои истории», UI kit Tabula,
  четыре языка интерфейса и изолированный авторский dev-просмотр.
- Реализована техническая основа NestJS/Express API и отдельного worker:
  health/readiness, OpenAPI, Prisma 7, PostgreSQL и транзакционная очередь pg-boss.
- Добавлены обычные PostgreSQL-сессии и отдельно включаемый локальный dev-вход.
  [Запуск и границы](docs/server-sessions.md).
- Добавлены серверные черновики, баланс и операция первой главы с сохранением
  книги через бесплатный подготовленный ответ worker.
  [Запуск и границы](docs/first-chapter.md); проверочный экран — `/dev/first-chapter/`.
  Настоящий ИИ и платежи не подключены.
- В `0.8.0` обычные форма, «Мои истории», читалка своей книги и профиль подключены
  к backend. Ожидание первой главы показано прямо в читалке без второго перехода.
  [Авторский интерфейс](docs/authoring-interface.md).
- В `0.9.0` добавлено продолжение своей книги: пожелания с автосохранением,
  ожидание/результат в читалке и статус на существующей карточке.
  [Запуск и границы подготовленного режима](docs/continuation.md).
- В `0.10.0` добавлены переписывание последней главы и авторский выбор
  кандидата в читалке, с отдельными пожеланиями и защитой повторных решений.
  [Запуск и границы](docs/rewrite.md). Платный ИИ не подключён.
- В `0.11.0` библиотека, подборки главной и чтение опубликованных книг
  подключены к новому API без требования входа. Приватные книги, авторская
  анкета и кандидаты не раскрываются. [Сценарий и запуск](docs/public-reading.md).
- В `0.12.0` при создании книги сохраняются связи со справочниками и публичные
  счётчики. Для новой БД после миграций нужен `npm run server:dictionary:seed`.
  Для существующей — [отдельный перенос книг](docs/dictionary-transition.md).
- В `0.22.0` в карточке пользователя доступна активность, на `/admin/monitor/` —
  состояние Worker, очереди и история генераций. После миграции
  `202612190004_monitor` перезапустите API и Worker.
- В `0.20.0` владелец назначает администраторов и управляет собственным
  аккаунтом. В [консоли администратора](docs/admin.md) на `/admin/users/`
  доступны управление балансом, правами, удаление и восстановление аккаунтов.
  [Справочники](docs/dictionary-transition.md#администрирование) открываются
  на `/admin/dictionary/`. Роли меняются только серверными командами.
- В `0.15.0` добавлены [подсказки и редактирование меток](docs/dictionary-transition.md#авторские-метки-и-подсказки)
  в форме и читалке. Фандом нужен для запуска первой главы.
- Старый Python, его локальные инструменты, создание пустой истории,
  редактор метаданных и сборка/публикация прежнего stage удалены
  по [ADR-0011](docs/adr/0011-remove-legacy-runtime.md).
  Уже работающий VPS, внешние исходники и Docker-данные этим не меняются.

Рабочее имя и SEO используют `apps/web/src/shared/config/brand.ts`.
Иконка вкладки — `apps/web/app/icon.svg`, BookOpen в палитре Tabula.

## Локальный frontend на Windows

Нужны Node.js **24.17.0** из `.nvmrc` и npm 11. Из корня проекта:

```powershell
npm ci
npm run dev
```

Открыть <http://127.0.0.1:3000/>. Docker и `.env.local` для frontend не нужны.
Не переносите cookie, ключи или базы с сервера.

Авторский сценарий без API:
<http://127.0.0.1:3000/my-stories/?preview=1> → создание с первой главой →
чтение → продолжение/переписывание → карточка истории.
Прямой вход: <http://127.0.0.1:3000/stories/new/?preview=1>.
Ответы подготовлены заранее, одна история хранится только в этой вкладке;
это не серверная генерация. [Границы демо](docs/authoring-preview.md).

Витрина компонентов: <http://127.0.0.1:3000/ui-kit/>.
Демо и витрина доступны только в `npm run dev`, не в production-сборке.
Для настоящего авторского пути запускайте `npm run dev:auth` с локальным API
по [инструкции](docs/authoring-interface.md). Профиль показывает серверную сессию.

Для [ручной проверки справочников](docs/dictionary-transition.md#интерактивная-проверка)
на отдельной QA нужны локальный Docker, `npm run server:build`, затем
`npm run catalog:review`. Во втором терминале — `npm run catalog:login`.
Повторяемые замеры и репетиция перехода — `npm run catalog:benchmark`.

## Команды из корня

| Команда                                        | Назначение                                                                    |
| ---------------------------------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`                                  | Frontend на loopback                                                          |
| `npm run check`                                | Формат, ESLint, FSD, типы, Vitest, тесты инструментов и серверные сборки/unit |
| `npm test`                                     | Разовый запуск frontend unit/component-тестов                                 |
| `npm run test:e2e`                             | Изолированный Next.js и Chromium desktop/mobile                               |
| `npm run test:production`                      | Сборка, настоящий production HTTP и закрытые dev-маршруты                     |
| `npm run build` / `npm start`                  | Сборка и локальный просмотр production frontend                               |
| `npm run server:build`                         | Общие пакеты, API и worker                                                    |
| `npm run server:db:up`                         | Изолированная локальная PostgreSQL                                            |
| `npm run server:db:migrate`                    | Прикладные миграции и установка схемы pg-boss                                 |
| `npm run server:dictionary:seed`               | Начальное наполнение справочников                                             |
| `npm run server:counters:check`                | Сверка публичных счётчиков                                                    |
| `npm run server:api` / `npm run server:worker` | Отдельный запуск серверных процессов                                          |
| `npm run server:test`                          | Настоящая интеграция в одноразовой QA PostgreSQL                              |
| `npm run dev:auth`                             | Frontend с явно включённым локальным подтверждением входа                     |
| `npm run server:dev:login`                     | Одноразовая локальная ссылка на вход                                          |
| `npm run server:dev:grant -- initial-10`       | Явное тестовое начисление 10 глав; повтор ключа не пополняет снова            |
| `npm run server:db:down`                       | Остановка dev-БД без удаления данных                                          |

Первый E2E-запуск требует браузер закреплённой версии:
`npm exec playwright install chromium`.
`test:e2e` использует порт 3100 и `apps/web/.runtime/next-tests`,
`test:production` — порт 3200 и `apps/web/.next`.
Production-проверку не запускайте одновременно с обычным dev/build, использующим `.next`.

Серверная основа запускается отдельно: [инструкция](docs/server-foundation.md).
Корневые `dev`, `build`, `start` по-прежнему относятся только к frontend.

## Структура

```text
apps/web/                 Next.js, app/, src/, tests/ и frontend-конфиги
apps/api/                 NestJS/Express HTTP-приложение
apps/worker/              отдельный процесс фоновых заданий
packages/backend/         общая серверная инфраструктура и Prisma-схема
packages/api-contracts/    браузерно-безопасные Zod-контракты
scripts/                  инструменты и проверки
docs/                     принятые правила, ADR и оставшиеся вопросы
compose.server.yaml       изолированная PostgreSQL dev/QA
Dockerfile                цели production (Web), api, worker и development
compose.yaml              только frontend, не полный production-продукт
package.json              единственный номер продукта и общие команды
package-lock.json         единственный lockfile
```

Frontend использует FSD Pages First; общие UI-компоненты — Tabula.
Шрифты локальные, темы светлая/тёмная/системная. Интерфейс поддерживает
русский, английский, испанский и бразильский португальский.
Тексты историй и ввод не переводятся при смене языка.

## Документы и дальнейшая работа

- [Продуктовые договорённости](docs/product.md).
- [Архитектура](docs/architecture.md) и [состояние проекта](docs/migration.md).
- [План backend и отложенный dev-вход](docs/backend-plan.md).
- [Локальный вход и серверные сессии](docs/server-sessions.md).
- [Первая глава с настоящим сохранением](docs/first-chapter.md).
- [Публичный каталог и чтение без входа](docs/public-reading.md).
- [UI kit](docs/ui-kit.md), [языки](docs/localization.md), [SEO](docs/seo.md).
- [CI](docs/ci.md), [Docker frontend](docs/deployment.md), [версии](docs/versioning.md).

Индексация выключена по умолчанию. Публикация образов,
доставка на VPS, OAuth и платный провайдер требуют отдельных задач.

Репозиторий: <https://github.com/nikmihalevich/fanfy-space>.
Проверки PR работают для `dev` и `main`; автоматической публикации больше нет.
Версию и русскоязычный журнал ведёт агент. Commit, tag, push, слияние и деплой —
только по прямому разрешению пользователя.
