# Persistent container image for the Deffizzy API.
# Railway, Zeabur, and similar providers should run this as one long-lived
# service so the Hikvision poller, SSE clients, and notification schedulers
# remain active.

FROM node:22-bookworm-slim AS build

ENV PNPM_HOME=/pnpm
ENV PATH="${PNPM_HOME}:${PATH}"
WORKDIR /app

RUN corepack enable && corepack install --global pnpm@10.26.1

COPY . .

RUN pnpm install --frozen-lockfile
RUN pnpm run build:api

# Keep only production dependencies for the runtime image. The API bundle
# externalizes nodemailer, while workspace packages are bundled by esbuild.
RUN pnpm deploy --legacy --filter @workspace/api-server --prod /prod/api

FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production
ENV PORT=8080
WORKDIR /app

COPY --from=build /prod/api/node_modules ./node_modules
COPY --from=build /app/artifacts/api-server/dist ./artifacts/api-server/dist
COPY --from=build /app/artifacts/api-server/public ./artifacts/api-server/public
COPY --from=build /app/artifacts/api-server/data ./artifacts/api-server/data
COPY --from=build /app/lib/db/drizzle ./lib/db/drizzle
COPY --from=build /app/pnpm-workspace.yaml ./pnpm-workspace.yaml

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "--max-old-space-size=192", "--enable-source-maps", "artifacts/api-server/dist/index.mjs"]