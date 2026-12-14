FROM node:24.17.0-bookworm-slim AS dependencies
WORKDIR /app
RUN chown node:node /app
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node apps/web/package.json ./apps/web/package.json
COPY --chown=node:node apps/api/package.json ./apps/api/package.json
COPY --chown=node:node apps/worker/package.json ./apps/worker/package.json
COPY --chown=node:node packages/backend/package.json ./packages/backend/package.json
COPY --chown=node:node packages/api-contracts/package.json ./packages/api-contracts/package.json
RUN npm ci

FROM dependencies AS development
ENV NODE_ENV=development
ENV NEXT_TELEMETRY_DISABLED=1
COPY --chown=node:node . .
RUN npm run build --workspace @fanfy/api-contracts
WORKDIR /app/apps/web
USER node
EXPOSE 3000
CMD ["node", "../../node_modules/next/dist/bin/next", "dev", "--hostname", "0.0.0.0"]

FROM dependencies AS build
ARG FNF_COMMIT_SHA=unknown
ENV FNF_COMMIT_SHA=$FNF_COMMIT_SHA
ENV NEXT_TELEMETRY_DISABLED=1
ENV FNF_STANDALONE=1
COPY . .
RUN npm run build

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
CMD ["node", "server.js"]
