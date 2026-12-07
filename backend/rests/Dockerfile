# The build context is the backend workspace root (docker-compose.yml: context ./backend),
# so every COPY path below is relative to backend/, and the package itself lives in rests/.
FROM node:24-alpine AS build
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY rests ./rests
RUN corepack enable && pnpm install --frozen-lockfile
RUN pnpm --filter @myapp/backend-rests run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY rests/package.json ./rests/package.json
RUN corepack enable && pnpm install --frozen-lockfile --prod
COPY --from=build /app/rests/dist ./rests/dist
EXPOSE 3000
CMD ["node", "rests/dist/server.js"]
