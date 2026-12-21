FROM node:24.17.0-bookworm-slim AS dependencies
WORKDIR /app
RUN chown node:node /app
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node apps/web/package.json ./apps/web/package.json
COPY --chown=node:node apps/api/package.json ./apps/api/package.json
COPY --chown=node:node apps/worker/package.json ./apps/worker/package.json
COPY --chown=node:node packages/backend/package.json ./packages/backend/package.json
COPY --chown=node:node packages/api-contracts/package.json ./packages/api-contracts/package.json
RUN npm ci --no-audit --no-fund

FROM dependencies AS contracts
COPY tsconfig.server.json ./
COPY packages/api-contracts packages/api-contracts
RUN npm run build --workspace @fanfy/api-contracts

FROM contracts AS server-build
COPY packages/backend/prisma packages/backend/prisma
COPY packages/backend/prisma.config.ts packages/backend/tsconfig.json packages/backend/
RUN npm run server:generate
COPY packages/backend/src packages/backend/src
RUN npm run build --workspace @fanfy/backend

FROM server-build AS api-build
COPY apps/api/src apps/api/src
COPY apps/api/tsconfig.json apps/api/
RUN npm run server:build:api

FROM server-build AS worker-build
COPY apps/worker/src apps/worker/src
COPY apps/worker/tsconfig.json apps/worker/
RUN npm run server:build:worker

FROM node:24.17.0-bookworm-slim AS server
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/backend/package.json packages/backend/
COPY packages/api-contracts/package.json packages/api-contracts/

FROM server AS api
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm ci --workspace @fanfy/api --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=server-build /app/packages/backend/dist packages/backend/dist
COPY --from=contracts /app/packages/api-contracts/dist packages/api-contracts/dist
COPY packages/backend/prisma.config.ts packages/backend/
COPY packages/backend/prisma packages/backend/prisma
COPY packages/backend/dictionary packages/backend/dictionary
COPY scripts/stage-init.sh scripts/stage-init.sh
COPY --from=api-build /app/apps/api/dist apps/api/dist
USER node
EXPOSE 3400
HEALTHCHECK --interval=20s --timeout=6s --start-period=60s CMD ["node","-e","fetch('http://127.0.0.1:3400/ready').then(r=>process.exit(+!r.ok))"]
CMD ["node","apps/api/dist/main.js"]

FROM server AS worker
# npm подтягивает необязательный CLI через peer @prisma/client; worker использует только сгенерированный клиент.
RUN npm ci --workspace @fanfy/worker --omit=dev --ignore-scripts --no-audit --no-fund \
    && rm -rf node_modules/prisma node_modules/@prisma/engines node_modules/.bin/prisma \
    && npm cache clean --force
COPY --from=server-build /app/packages/backend/dist packages/backend/dist
COPY --from=contracts /app/packages/api-contracts/dist packages/api-contracts/dist
COPY --from=worker-build /app/apps/worker/dist apps/worker/dist
USER node
HEALTHCHECK --interval=20s --timeout=5s CMD ["node","-e","process.exit(+(Date.now()-require('fs').statSync('/tmp/worker-ready').mtimeMs>45000))"]
CMD ["node","apps/worker/dist/main.js"]

FROM dependencies AS development
ENV NODE_ENV=development
ENV NEXT_TELEMETRY_DISABLED=1
COPY --chown=node:node . .
RUN npm run build --workspace @fanfy/api-contracts
WORKDIR /app/apps/web
USER node
EXPOSE 3000
CMD ["node", "../../node_modules/next/dist/bin/next", "dev", "--hostname", "0.0.0.0"]

FROM contracts AS build
ARG FNF_COMMIT_SHA=unknown
ENV FNF_COMMIT_SHA=$FNF_COMMIT_SHA
ENV NEXT_TELEMETRY_DISABLED=1
ENV FNF_STANDALONE=1
COPY apps/web apps/web
RUN --mount=type=bind,target=/context set -eu; \
    if [ "$FNF_COMMIT_SHA" = auto-dev ]; then \
      test "$(cat /context/.git/HEAD)" = 'ref: refs/heads/dev'; \
      FNF_COMMIT_SHA=$(cat /context/.git/refs/heads/dev); \
      node -e 'if (!/^[a-f0-9]{40}$/.test(process.env.FNF_COMMIT_SHA)) process.exit(1)'; \
    fi; \
    npm run build

FROM node:24.17.0-bookworm-slim AS production
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
WORKDIR /app/apps/web
USER node
EXPOSE 3000
HEALTHCHECK --interval=20s --timeout=6s CMD ["node","-e","fetch('http://127.0.0.1:3000/api/health/').then(r=>process.exit(+!r.ok))"]
CMD ["node", "server.js"]
