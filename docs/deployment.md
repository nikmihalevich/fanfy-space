# Docker frontend и границы доставки

Старые Python/stage Compose, publisher и workflow публикации удалены
по [ADR-0011](adr/0011-remove-legacy-runtime.md).
Уже работающий VPS этим не обновляется и не останавливается.
Новая схема доставки API/worker пока не реализована.

## Что осталось

`Dockerfile` и `compose.yaml` запускают **только frontend**.
Они не содержат продуктовый NestJS API, worker, PostgreSQL, OAuth, HTTPS
или reverse proxy и не являются готовым production-продуктом.
Изолированная локальная PostgreSQL описана отдельно в
[server-foundation.md](server-foundation.md).

Для Windows frontend Docker не требуется: `npm run dev`.

При отдельно разрешённой локальной проверке Docker:

```text
docker compose up --build -d
docker compose down
```

Адрес — `http://127.0.0.1:3000/`, без публикации порта на внешнем интерфейсе.
Production-образ использует Next.js standalone и непривилегированного пользователя.
Сборка выполняется по корневому lockfile, результат находится в
`/app/apps/web`; Windows `node_modules`, env и артефакты не копируются.

`compose.dev.yaml` — необязательный frontend-only override с `next dev`
и read-only bind mounts `apps/web/app`, `src`, `public`.
Оба frontend-образа собирают общий браузерно-безопасный пакет контрактов;
это не включает API/worker и не подключает БД. Dev-вход в этих Compose
не включён; локальная проверка входа описана в [server-sessions.md](server-sessions.md).
Не открывать dev-сервер в интернет. Проверка конфигурации не разрешает деплой.

## Перед новой доставкой

Отдельно согласовать образы API/worker и совместимость миграций/заданий,
закрытый доступ, связь frontend с API, сессии, CSRF, HTTPS, runtime-секреты,
backup/restore PostgreSQL и план отката.
Не использовать старый канал публикации или старые данные автоматически.
Индексация и публичная готовность — отдельные решения.
