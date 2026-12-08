### Start MyApp with Docker Compose

From the project root, run `docker compose up -d --build`. The `provision`
service adds the required token claims and grants the backend read access in
both new and existing `myapp` realms. It uses the existing PostgreSQL volume.

- [MyApp](http://localhost:4200/login) → **Sign in with Keycloak** → use the demo
  account `alice` / `Alice123!` or `bob` / `Bob12345!`.
- [Keycloak Admin Console](http://localhost:8080/admin/master/console/) uses the
  `master` realm and the bootstrap account `admin` / `admin` on a fresh setup.
- [Backend health](http://localhost:3000/api/health) checks service-account token
  issuance. Open the profile in MyApp to verify the full sign-in flow.
- Every Keycloak **Admin REST** call the backend makes is written by hand in
  `backend/rests/src/keycloak-api.ts` (one function per endpoint, local response
  interfaces). The OpenAPI-generated types (`backend/rests/src/keycloak-admin-api.d.ts`)
  were removed on 2026-12-07; `backend/keycloak-api/openapi.json` is kept as a
  reference document (`backend/keycloak-api/README.md` explains how to refresh it).
  OIDC endpoints (token, discovery, JWKS) were never part of that spec and stay
  plain `fetch` calls.

**Backend** (install in `backend/`, scripts in `backend/rests/`):
```bash
pnpm install         # run in `backend/`; corepack runs the pinned pnpm 12.26.0; layout settings come from backend/pnpm-workspace.yaml
pnpm run build       # tsc -p tsconfig.json → dist/  (always run before pnpm start)
pnpm run dev        # tsx watch src/server.ts (no dist needed)
pnpm test           # vitest run (25 tests in 4 suites, ~0.2s, passes) — Vitest replaced Jest on 2026-12-08 (§8.18)
pnpm run typecheck  # tsc -p tsconfig.test.json --noEmit — strict type-check of src + test
pnpm run lint       # eslint src test → green (0 problems)
pnpm run lint:fix   # eslint src test --fix
pnpm start          # prestart rebuilds dist, then node dist/server.js (§8.1)
pnpm run format      # prettier --write: src/**/*.ts, test/**/*.ts, eslint.config.ts, vitest.config.mts, package.json, tsconfig.json, tsconfig.test.json
pnpm run format:check # prettier --check, exits 0 when every file is already formatted
```

**Frontend** (in `frontend/`):
```bash
pnpm install         # green; pins fixed (§8.2) — Angular 22.3.0, TypeScript 6.0.3, vitest 5.1.2, prettier 3.10.1
pnpm start          # ng serve, proxies /api → http://localhost:3000 via proxy.conf.json
pnpm run build       # output dist/myapp-frontend
pnpm run watch       # incremental dev build
pnpm test           # ng test → Vitest
pnpm run lint       # ng lint (angular-eslint on src/**/*.ts and src/app/**/*.html, prettier/prettier) → green
pnpm run lint:fix   # ng lint --fix
pnpm run format      # prettier --write: src/**/*.{ts,html,css} + angular.json, eslint.config.ts, package.json, proxy.conf.json, tsconfig*.json
pnpm run format:check # prettier --check, exits 0 when every file is already formatted
```

**Run project in production (use docker compose)** (in the project root):
```bash
docker compose up --build            # db → keycloak → provision → backend → frontend
docker compose up -d --build backend # reload backend docker after change backend code
# docker compose config --quiet
# docker compose ps -a
# docker compose logs -f keycloak provision
```

**Frontend development**:
```bash
# run docker: db → keycloak → provision → backend → frontend
docker compose up --build 
# stop frontend docker, freeing port 4200. `db`, `keycloak`, `provision`, `backend` keep running
docker compose stop frontend 
cd ./frontend
pnpm start          # `ng serve` with the **development** configuration and `proxyConfig: proxy.conf.json` (from `frontend/angular.json:49-53`)

# production build and deploy to container
cd frontend && pnpm run watch      # incremental build only, no server
cd frontend && pnpm test           # Vitest via ng test
cd frontend && pnpm run lint
cd frontend && pnpm run build      # production bundle → dist/myapp-frontend/browser
docker compose up -d frontend      # bring the nginx container back (port 4200: only one at a time)
docker compose stop frontend       # stop it again for host development
```

- `frontend/src/app/config.ts` already uses `API_BASE_URL = '/api'`; `proxy.conf.json` maps `/api` → `http://localhost:3000`, which is the backend container's published port. So requests are same-origin — CORS (`ALLOWED_ORIGINS: http://localhost:4200`) is not exercised in dev mode.
- Keycloak URLs (`http://localhost:8080`) and the registered redirect URIs (`http://localhost:4200`, `/`, `/login`, `/user-info`) are unchanged.


**Backend development**:

```bash
cp backend/rests/.env.example backend/rests/.env   # KEYCLOAK_URL=http://localhost:8080 (host-side Keycloak)
docker compose stop backend            # frees 3000
cd backend/rests && pnpm run dev     # tsx watch src/server.ts
```
The proxy target in `proxy.conf.json` (`http://localhost:3000`) stays the same. `pnpm start` in `backend/rests/` rebuilds `dist/` first (`prestart`), so it never runs a stale build (§8.1).

**Одна оговорка о демо-данных (не связана с dev-сервером)**

Карточка профиля показывает `Department: —`, `Email: alice@xx.com` «not verified», пустые Groups — это **живой realm в волюме**, а не `infra/myapp-realm.json` (в котором есть `department=Finance`, `alice@example.com`, `emailVerified: true`). Импорт при старте пропускает уже существующий realm (см. комментарий в `infra/provision-keycloak.sh:21-22`), поэтому правки JSON не попадают в работающий realm. Для сброса: `docker compose down -v && docker compose up -d` (чистый импорт), затем `docker compose up --force-recreate provision`, чтобы заново применить мапперы и выдачу роли `view-users`.
