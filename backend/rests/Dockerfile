# Deployment build of the MyApp backend. docker-compose.yml sets the context to the
# repository root (dockerfile: rests/Dockerfile lives in backend/, not at the context root),
# because the backend runs on @myapp/keycloak-api — the OpenAPI client generated from the
# vendored spec openapi/openapi.json (keycloak-admin2.ts imports it; routes.ts imports
# keycloak-admin2.ts). Every COPY path below is relative to the repository root.
# The base image is pinned to node:24.18-alpine: backend/package.json declares engines.node
# "~24.18.0" with engineStrict, and node:24-alpine rolls forward to newer minors (24.23
# today), which pnpm rejects with ERR_PNPM_UNSUPPORTED_ENGINE.
FROM node:24.18-alpine AS build
WORKDIR /app/backend
COPY backend/pnpm-workspace.yaml backend/package.json backend/pnpm-lock.yaml backend/.prettierrc.mjs backend/.prettierignore ./
COPY backend/keycloak-api ./keycloak-api
COPY backend/rests ./rests
COPY openapi/openapi.json /app/openapi/openapi.json
RUN corepack enable && pnpm install --frozen-lockfile
# openapi-generator-cli runs the Java generator jar (backend/keycloak-api/generators/7.28.0.jar,
# vendored in git), so the build stage installs a JRE — node:24.18-alpine ships without Java.
# gen:api writes keycloak-api/src/api (gitignored on the host, §8.16); build:api compiles it
# into dist/js + dist/types; rests compiles last, so src/keycloak-admin2.ts resolves the
# workspace package.
RUN apk add --no-cache openjdk17-jre-headless \
    && pnpm --filter @myapp/keycloak-api run gen:api \
    && pnpm --filter @myapp/keycloak-api run build \
    && pnpm --filter @myapp/backend-rests run build

FROM node:24.18-alpine
WORKDIR /app/backend
ENV NODE_ENV=production
COPY backend/pnpm-workspace.yaml backend/package.json backend/pnpm-lock.yaml ./
COPY backend/keycloak-api/package.json ./keycloak-api/package.json
COPY backend/rests/package.json ./rests/package.json
RUN corepack enable && pnpm install --frozen-lockfile --prod
COPY --from=build /app/backend/keycloak-api/dist ./keycloak-api/dist
COPY --from=build /app/backend/rests/dist ./rests/dist
EXPOSE 3000
CMD ["node", "rests/dist/server.js"]
