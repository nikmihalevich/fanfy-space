FROM node:24.17.0-bookworm-slim AS dependencies
WORKDIR /app
RUN chown node:node /app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci

FROM dependencies AS development
ENV NODE_ENV=development
ENV NEXT_TELEMETRY_DISABLED=1
COPY --chown=node:node . .
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "dev", "--hostname", "0.0.0.0"]

FROM dependencies AS build
ARG FNF_STAGE_DEMOS=0
ARG FNF_COMMIT_SHA=unknown
ENV FNF_STAGE_DEMOS=$FNF_STAGE_DEMOS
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
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
