#!/bin/sh
# Разовая замена CMD для одной реплики API. Обычный запуск не меняет схему.
set -eu
cd /app
test "$FNF_SERVER_MODE" = stage
test "$NODE_ENV" = production
case "${1:-}" in
  first|upgrade) ;;
  *) echo 'Укажите first или upgrade.' >&2; exit 1 ;;
esac
npm run server:db:migrate
npm run server:dictionary:seed
if [ "$1" = first ]; then
  npm run stage:seed
fi
npm run server:counters:check
exec node apps/api/dist/main.js
