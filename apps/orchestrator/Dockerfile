# Build the Orchestrator from the monorepo root:
# docker build -f apps/orchestrator/Dockerfile -t encep-orchestrator .
FROM node:22-bookworm-slim AS build
WORKDIR /workspace

RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter '@encep/orchestrator...' build
RUN pnpm --filter @encep/orchestrator db:generate -- --schema=prisma/schema.prisma

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV ENCEP_ADAPTER=mock
ENV ENCEP_ORCHESTRATOR_PORT=4000
WORKDIR /workspace

COPY --from=build --chown=node:node /workspace /workspace

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.ENCEP_ORCHESTRATOR_PORT || 4000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/orchestrator/dist/index.js"]
