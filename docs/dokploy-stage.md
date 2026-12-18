# Fanfy — закрытый Stage в Dokploy Self-Hosted

Версия 0.16.0. Project **Fanfy**, Environment **Stage**. Только тестовые
данные. Внешний доступ: HTTPS → Traefik с Basic Auth → Next.js. Браузер
обращается только к `https://dev.fanfy.space`. Next.js выполняет SSR и
передаёт разрешённые same-origin запросы в NestJS. API и отдельный Worker
используют одну PostgreSQL 17 (включая `fanfy_jobs`). Состояние приложений
не требует постоянных дисков. Покупки и внешние модели не используются.
С 0.17.0 [вход Google](google-login.md) можно включить отдельно после настройки.

## Карточки Application

Источник: GitHub `https://github.com/nikmihalevich/fanfy-space.git`,
ветка `feat/server-first-chapter`. Для закрытого репозитория разрешить
чтение в подключении GitHub Dokploy. Build Path — корень `/`, Build Type —
**Dockerfile**. У всех по одной реплике, Auto Deploy и Preview Deployments
выключены. Первое и последующие обновления — кнопкой Deploy. Сверяйте
SHA у всех приложений при совместном обновлении.

| Application  | Dockerfile Path | Docker Context Path | Docker Build Stage | Внутренний порт | Проверка образа              | Домен             |
| ------------ | --------------- | ------------------- | ------------------ | --------------- | ---------------------------- | ----------------- |
| fanfy-web    | `Dockerfile`    | `.`                 | `production`       | 3000            | `GET /api/health/`           | `dev.fanfy.space` |
| fanfy-api    | `Dockerfile`    | `.`                 | `api`              | 3400            | `GET /ready`                 | нет               |
| fanfy-worker | `Dockerfile`    | `.`                 | `worker`           | нет             | свежесть `/tmp/worker-ready` | нет               |

`production` — имя цели **сборки Web**, не режим сервиса. Не выбирать
`development`, Compose или Nixpacks. Поля опубликованных Ports оставить пустыми
даже у Web: укажите 3000 как Container Port домена. Без переопределения
Health Check используются проверки Dockerfile (интервал 20 с, три попытки,
для API start period 60 с). API `/health` — только процесс, `/ready` проверяет
БД и обе очереди. Web проверяет свою конфигурацию stage, не API. Worker
обновляет файл после сверки операций и проверки БД/очередей; порог 45 с.
Не монтировать `/tmp` только для чтения. При остановке дать SIGTERM 20–30 с.

### Сеть и база

1. Создать **Database → PostgreSQL** `fanfy-postgres`, образ `postgres:17.12-bookworm`
   или согласованный патч 17. База `fanfy_stage`. Убедиться, что для PostgreSQL 17
   `/var/lib/postgresql/data` находится на постоянном томе. Одна реплика,
   не переносить на узел без этого тома. External Port не задавать.
2. Использовать отдельного владельца пустой БД с LOGIN, CONNECT, CREATE в БД,
   USAGE/CREATE в `public`, правом создавать схему `fanfy_jobs`, таблицы, индексы,
   функции и триггеры. Объекты должны оставаться
   доступны этой роли для DDL и DML, advisory locks и фоновых задач.
   Не передавать суперпользователя кластера приложению.
   Для уже созданной БД смена `POSTGRES_*` не меняет
   существующие роли и пароль.
3. Взять **Internal Host** БД и реальное DNS-имя сервиса API (App Name
   в Dokploy, не подпись карточки). Порты 5432 и 3400. Использовать DNS-метки
   с буквами, цифрами, дефисом; при необходимости назначить сетевой alias.
   Не использовать IP контейнера, localhost, URL панели или внешний адрес.
4. В Docker → Networks для Swarm использовать overlay. Рекомендуются две
   отдельные сети: Web + API, API + Worker + PostgreSQL. В Advanced → Networks
   подключить соответствующие сети, у внутренних сервисов убрать общую
   `dokploy-network`, если версия панели поддерживает Detach. Web оставить
   доступным Traefik. Проверить разрешение имён именно из нужного сервиса
   после Redeploy. Общая сеть по умолчанию доступна другим приложениям сервера.
   Внутренний HTTP допустим только в доверенной сети.
5. На единственном домене Web настроить HTTPS, сертификат и Basic Auth на
   **весь** хост, включая `/api/`, `/dev/login/`, `_next` и статику.
   Не оставлять обходного домена или прямого порта. Сохранять Host, Origin,
   Cookie, Set-Cookie и X-CSRF-Token. Заголовок Authorization после Basic Auth
   можно удалять. Не кешировать ответы приватных страниц, API и RSC. Не писать
   тела запросов и cookie в логи. Не включать доступ, пока защита не проверена.

## Настройки окружения

В Environment приложений задавать **runtime** переменные. Ниже условные имена
и заполнитель, заменить их до запуска. Секрет БД задавать только API и Worker.
Строка без query/fragment; логин и пароль кодировать как компоненты URL
(например, `@` → `%40`). Имя `fanfy_stage` и порт 5432 проверяются явно.

**fanfy-web**

```dotenv
NODE_ENV=production
FNF_SERVER_MODE=stage
FNF_AUTH_WEB_ORIGIN=https://dev.fanfy.space
FNF_INTERNAL_API_ORIGIN=http://api-internal:3400
FNF_SEO_INDEXING=0
```

**fanfy-api**

```dotenv
NODE_ENV=production
FNF_SERVER_MODE=stage
FNF_API_PORT=3400
FNF_AUTH_WEB_ORIGIN=https://dev.fanfy.space
FNF_INTERNAL_API_ORIGIN=http://api-internal:3400
FNF_DATABASE_URL=postgresql://stage_owner:REPLACE_URL_ENCODED@db-internal:5432/fanfy_stage
```

**fanfy-worker**

```dotenv
NODE_ENV=production
FNF_SERVER_MODE=stage
FNF_DATABASE_URL=postgresql://stage_owner:REPLACE_URL_ENCODED@db-internal:5432/fanfy_stage
```

`NODE_ENV=production` уже установлен образами. Web слушает `HOSTNAME=0.0.0.0`,
`PORT=3000`; `FNF_API_PORT` по умолчанию 3400. Оба origin должны совпадать
между Web и API, без завершающего слеша, пути, логина, query и fragment.
При смене домена или DNS перезапустить приложения с новыми настройками.
Не задавать `FNF_DEV_LOGIN`, `FNF_DEV_FIRST_CHAPTER`, `FNF_SERVER_QA`,
`FNF_DEV_API_ORIGIN`, `FNF_AUTHORING_API_ORIGIN`, `FNF_PUBLIC_API_ORIGIN`,
`FNF_SITE_ORIGIN` и локальные флаги сборки. Не передавать секреты через
`NEXT_PUBLIC_*`, Docker ARG или Build Time Arguments.

Build-time: Node 24.17.0, `npm ci` по корневому lockfile, BuildKit.
Для Web Dockerfile задаёт `FNF_STANDALONE=1`; `FNF_APP_VERSION` берётся из
корневого package.json. Необязательный аргумент `FNF_COMMIT_SHA` — 40 строчных
hex-символов либо `auto-dev`. Для Web в Dokploy укажите Build Argument
`FNF_COMMIT_SHA=auto-dev`: BuildKit читает HEAD и локальный файл ссылки dev
из checkout. При другой ветке, detached HEAD или отсутствии loose ref сборка
останавливается. Не задавайте постоянный SHA. Без аргумента версия коммита
неизвестна. Домен и доступ к БД при сборке не нужны.
Next.js читает server-only конфигурацию при динамическом рендеринге и в
Route Handlers. В браузер передаётся доступность входа, не DNS сервиса.

## Первый запуск

1. Запустить PostgreSQL, проверить том и готовность `pg_isready`. Защиту
   Traefik подготовить до подключения домена. Создать три карточки и заполнить
   Environment. Worker и Web пока не запускать.
2. Только на **одной** реплике API, Advanced → Run Command: Command `/bin/sh`,
   Args отдельными элементами `/app/scripts/stage-init.sh` и `first`
   (эквивалент `/bin/sh /app/scripts/stage-init.sh first`). Сохранить и Deploy.
   Это явная разовая замена команды запуска. Скрипт выполняет из `/app`:

   ```sh
   npm run server:db:migrate
   npm run server:dictionary:seed
   npm run stage:seed
   npm run server:counters:check
   exec node apps/api/dist/main.js
   ```

   Первая команда последовательно вызывает Prisma 7 `migrate deploy` и
   инициализацию pg-boss. Нет `reset`, `db push` или фонового мигратора.
   При ошибке выполнение прерывается. Не запускать вторую копию скрипта.
   Если панель не разделяет Command и Args, проверить итоговые аргументы
   задачи Swarm до запуска. Эти же npm-команды можно выполнять вручную в
   одноразовом контейнере **нового образа API** в той же сети с его окружением.

3. В логах проверить успешные миграции, при первом запуске 200 значений
   справочников, четыре UUID аккаунтов и `differences: []`. После `/ready` 200
   **очистить Command и Args**, сохранить, повторно развернуть API с обычным
   CMD на том же SHA. Обычный CMD ничего не заполняет. Не оставлять временную
   команду для рестартов. Не сбрасывать БД при ошибке подготовки.
4. Запустить Worker, дождаться healthy. Запустить Web. Проверить health
   внутри сети и Basic Auth снаружи, затем провести проверку ниже.

Начальный импорт допускается в пустую по аккаунтам БД после загрузки словарей.
В одной транзакции под advisory lock создаются 128 публичных и 4 приватные
книги по 1–7 глав, четыре языка, черновики, предложения и отклонённые заявки.
Для объединения есть «Город туманов» и «Город в тумане». Это импорт готовых
текстов без расходов; новые операции выполняет настоящий Worker.
При повторе четыре личности служат маркером: команда выводит их UUID и
не правит записи. Частичный неизвестный набор аккаунтов — ошибка. Словари
добавляют только отсутствующие записи. Повторный запуск не восстанавливает
отозванные роли, баланс, удалённые метки или предыдущие решения модерации.

## Доступ и обслуживание

Выполнять в приватном терминале **API**, `cd /app`, от пользователя `node`.
Для ссылки выбрать одну команду. Вывод содержит секрет: не запускать через
публичные логи сборки, не сохранять в отчётах, передавать адресату лично.

```sh
npm run stage:login -- admin
npm run stage:login -- user
npm run stage:login -- private
npm run stage:login -- empty
```

`admin` — администратор, `user` — автор, `private` — автор с правом приватной
публикации (по 500 глав), `empty` — без баланса. Только эти четыре псевдонима.
Сначала пройти Basic Auth, затем открыть ссылку в этом браузере. Токен
действует 5 минут, передаётся во fragment, удаляется из адресной строки и
обменивается через POST только по кнопке. GET сам по себе вход не выполняет.
Повторное использование невозможно. `/dev/login/` и ограниченный
`/api/dev/auth/` обслуживают подтверждение и сессию, не выпуск ссылок.
Cookie `fnf_session`: HttpOnly, Secure, SameSite=Lax, Path=/, 7 суток.
Для каждого устройства выпускать отдельную ссылку. Выход завершает только
эту сессию. Basic Auth не выдаёт аккаунт Fanfy или роль. Для записи проверяются
точный HTTPS Origin и CSRF сессии, кроме самого обмена одноразового токена.
NestJS не доверяет Forwarded; мост не пересылает Basic Auth в API.

```sh
npm run stage:grant -- user review-001 50
npm run admin:grant -- <UUID>
npm run admin:revoke -- <UUID>
npm run server:counters:check
```

Вместо `<UUID>` подставить UUID из `npm run stage:seed`, без скобок.
Начисление: псевдоним, уникальный ключ `[a-zA-Z0-9:_-]` длиной 1–100,
целое число 1–10000. Повтор того же ключа с тем же количеством не удваивает
баланс, другое количество — конфликт. Это запись в журнале, не покупка.
Роль меняется под блокировкой с аудитом `AdminAction` и отзывом активных
сессий аккаунта. Для входа после смены роли выпустить новую ссылку.

## Приёмка и диагностика

- Извне без Basic Auth — 401, после авторизации — главная, библиотека,
  поиск, фильтры, языки и чтение. В Network браузера нет внутренних имён.
  Проверить `robots.txt`, noindex, 404 для `/ui-kit/` и `/dev/first-chapter/`.
- В двух браузерах проверить вход, повтор ссылки, cookie и независимый выход.
  Для `user` запрос `/api/authoring/dictionary/` должен вернуть 403 (сама
  оболочка `/admin/` может вернуть 200), для `admin` — 200. Проверить
  редактирование, модерацию, предварительный расчёт и объединение дублей.
- Сохранить черновик, начать книгу, закрыть вкладку, открыть «Мои истории».
  Проверить продолжение, переписывание, выбор варианта и списания. Для
  `private` убрать публикацию, проверить недоступность другому аккаунту.
  После перезапуска Worker убедиться в завершении очереди без второго списания.
- 503 Web health — проверить stage и origin. 503 каталога при живом Web —
  DNS/сеть/API; из Web выполнить
  `node -e "fetch(process.env.FNF_INTERNAL_API_ORIGIN+'/ready').then(r=>console.log(r.status))"`.
  Таймаут моста 8 с. Не заменять недоступность пустым каталогом.
- 403 при записи — сравнить внешний Host, HTTPS Origin, внутренний Host API
  с портом, CSRF и cookie. Не исправлять через `trust proxy=true`.
  При 401 отличать запрос Basic Auth от отсутствующей сессии приложения.
- API/Worker не стартует — проверить 17-ю версию БД, URL, права, завершение
  миграций, оба словаря и очереди. При сбое миграции проверить `_prisma_migrations`
  и причину в закрытом терминале. Не помечать миграцию применённой вслепую.
  Worker unhealthy — проверить соединение с БД, файл в `/tmp`, ошибки сверки
  и доступную память. Не удалять задания или резервы вручную.
- При расхождении счётчиков остановить запись, сохранить копию БД, разобраться
  с причиной. Для подтверждённого пересчёта — `npm run server:counters:rebuild`
  и затем `npm run server:counters:check`.

## Обновления, ресурсы и восстановление

До каждой смены схемы сделать резервную копию (включая `public`, `fanfy_jobs`,
миграции и права), проверить восстановление в изолированное окружение.
Зафиксировать предыдущий SHA/образ, совместимость контрактов и формата заданий.
Без изменений БД вручную обновлять только затронутые приложения. Для
Worker достаточно Deploy `fanfy-worker`: новые задачи остаются в БД, API
не требует его работающего процесса. Разрешить завершение активной работы.

С новыми миграциями закрыть запись, дождаться завершения операций, остановить
Worker и старый API при несовместимых изменениях. Развернуть одну реплику
API нового SHA с временным `/bin/sh /app/scripts/stage-init.sh upgrade`.
Это тот же порядок **без** тестового импорта. Проверить `/ready`, убрать
переопределение, подтвердить обычный старт. Далее Worker, Web, приёмка.
Не смешивать версии при несовместимом изменении API или формата заданий.

Для отката приложения выбрать предыдущий совместимый образ/ревизию в Dokploy
с обычным CMD. Откат не меняет PostgreSQL. При несовместимой схеме оставить
запись закрытой, исправить миграцию вперёд либо восстановить копию на отдельный
том в другой изолированный экземпляр PostgreSQL с БД `fanfy_stage`. Сверить
книги, операции, баланс и очередь до переключения URL API и Worker. Старый том
сохранить, отдельно согласовать перенос записей после момента копии.

Watch Paths для будущего Auto Deploy (каждый шаблон отдельно, от корня):

- Всем: `Dockerfile`, `.dockerignore`, `package.json`, `package-lock.json`,
  `.nvmrc`, `tsconfig.server.json`, `apps/*/package.json`,
  `packages/*/package.json`, `packages/api-contracts/**`.
- Web: `apps/web/**`.
- API: `apps/api/**`, `packages/backend/**`, `scripts/stage-init.sh`.
- Worker: `apps/worker/**`, `packages/backend/**`.

BuildKit пропускает ненужные цели. Изменение только исходников Worker
не требует API, изменение только Web не требует Worker. Корневой lockfile
и манифесты общие. Стартовый ориентир для одного небольшого стенда с локальной
сборкой — 4 vCPU, 8 ГиБ RAM, 30 ГиБ свободного диска плюс данные и копии;
это оценка, не измеренный минимум. Собирать последовательно, контролировать
память `next build`, место под слои и WAL. На API и Worker учитывать до
4 соединений Prisma и 4 pg-boss на процесс, запас для миграций и обновлений.

Официальные инструкции Dokploy: [Build Type](https://docs.dokploy.com/docs/core/applications/build-type),
[Advanced](https://docs.dokploy.com/docs/core/applications/advanced),
[Networks](https://docs.dokploy.com/docs/core/networks),
[Databases](https://docs.dokploy.com/docs/core/databases),
[Variables](https://docs.dokploy.com/docs/core/variables),
[Watch Paths](https://docs.dokploy.com/docs/core/watch-paths).
