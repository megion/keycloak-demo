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

**Run project in production (use docker compose)** (in the project root):
```bash
docker compose up --build            # db → keycloak → provision → backend → frontend
docker compose up -d --build backend # reload backend docker after change backend code
```
The `backend` image is built from the **repository root** (`docker-compose.yml`: `context: .`, `dockerfile: backend/rests/Dockerfile`) because the build needs `openapi/openapi.json`: the build stage installs `openjdk17-jre-headless` and runs `pnpm --filter @myapp/keycloak-api run gen:api` (the vendored generator jar `backend/keycloak-api/generators/7.28.0.jar` works offline) plus `build`, and the runtime stage copies both `keycloak-api/dist/` and `rests/dist/`. The base image is pinned to `node:24.18-alpine` to match `engines.node`/`engines.pnpm` in `backend/package.json`, and a root `.dockerignore` keeps `node_modules`, `dist/`, `.angular/`, `.turbo/` and `keycloak-api/src/api/` out of the context (AGENTS.md §8.21).

**Frontend development**:

```bash
docker compose up --build       # run docker: db → keycloak → provision → backend → frontend

# frontend development
docker compose stop frontend    # stop frontend docker, freeing port 4200
cd ./frontend
pnpm start                      #  `proxyConfig: proxy.conf.json`

# production build and deploy frontend container
docker compose up -d frontend      # bring the nginx container back (port 4200: only one at a time)
```

- `frontend/src/app/config.ts` already uses `API_BASE_URL = '/api'`; `proxy.conf.json` maps `/api` → `http://localhost:3000`, which is the backend container's published port. So requests are same-origin — CORS (`ALLOWED_ORIGINS: http://localhost:4200`) is not exercised in dev mode.
- Keycloak URLs (`http://localhost:8080`) and the registered redirect URIs (`http://localhost:4200`, `/`, `/login`, `/user-info`) are unchanged.


**Backend development**:

```bash
cp backend/rests/.env.example backend/rests/.env   # KEYCLOAK_URL=http://localhost:8080 (host-side Keycloak)
docker compose stop backend                        # frees 3000
cd backend/rests && pnpm run dev                   # tsx watch src/server.ts
```
The proxy target in `proxy.conf.json` (`http://localhost:3000`) stays the same. `pnpm start` in `backend/rests/` rebuilds `dist/` first (`prestart`), so it never runs a stale build (§8.1).

**Одна оговорка о демо-данных (не связана с dev-сервером)**

Карточка профиля показывает `Department: —`, `Email: alice@xx.com` «not verified», пустые Groups — это **живой realm в волюме**, а не `infra/myapp-realm.json` (в котором есть `department=Finance`, `alice@example.com`, `emailVerified: true`). Импорт при старте пропускает уже существующий realm (см. комментарий в `infra/provision-keycloak.sh:21-22`), поэтому правки JSON не попадают в работающий realm. Для сброса: `docker compose down -v && docker compose up -d` (чистый импорт), затем `docker compose up --force-recreate provision`, чтобы заново применить мапперы и выдачу роли `view-users`.
