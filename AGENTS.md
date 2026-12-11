# AGENTS.md — handover document for `keyclock-demo` ("MyApp")

Author: outgoing senior engineer. Last verified: 2026-11-26, re-verified 2026-12-03 after the backend was refactored so that **every Keycloak Admin REST call is driven by the vendored OpenAPI spec** (§6, §8.16), re-verified 2026-12-08 after the backend suite moved from Jest to Vitest and the workspace toolchain moved to the backend root (§8.18, §8.19), and re-verified 2026-12-11 after the Docker deployment was fixed (§8.21): `docker compose up --build` runs the whole stack.
Everything below was checked by running the build, the tests, the config validators and a live Keycloak 26.0.8 — not copied from comments. §8 states which claims were executed and which are code-reading findings.

Read this file before touching anything. It replaces `avante.md` (see §12).

---

## 1. TL;DR — what this project actually is

A **Keycloak 26 identity/authentication demo**, not an e-commerce platform.
It is a three-part stack that demonstrates one thing end-to-end: **how an Angular SPA logs in via Keycloak, and how a Node/Express REST API verifies the resulting JWT and reads the user's profile from the Keycloak Admin REST API**.

- No application database, no orders, no catalog, no Java/JavaEE code. PostgreSQL exists only as Keycloak's own datastore.
- Two pages: `/login` and `/user-info`. Three REST endpoints: `/api/health`, `/api/user-info`, `/api/users/:id`.
- Demo quality: it works for a happy path with two hardcoded users. It is **not** production-ready (see §9).
- Git was initialized during this handover (2026-11-26): branch `main`, tag `backend-working` → `18a62ea` (the initial commit). `main` now has 9 commits (the newest two, 2026-12-03, are the OpenAPI refactor and its doc sync) and is **two commits ahead of `origin/main`** — neither has been pushed. There is **no history before `18a62ea`** — do not assume any. Two local branches diverge from `main` and are **not merged**: `fix_docker` (`43861a9`, 2026-11-27) and `fix2_by_local_llm` (`4172b88`, 2026-11-30); they lack `infra/provision-keycloak.sh` and carry older infra files. `fix-ui-keycloak-login` points at `937f64a`, which is an ancestor of `main`. Treat `main` as the source of truth.

Current state of the code (verified):

| Area | Status |
|---|---|
| Package manager | **pnpm 12.26.0** for the backend workspace (pinned in `backend/package.json` via `packageManager` + `engines` + `engineStrict`, relocated there on 2026-12-07) and **pnpm 12.23.0** for the frontend, both run through corepack. Backend install/build/tests green; frontend install green; the backend Docker image builds (repo-root context, `backend/rests/Dockerfile`, §8.21) and serves `/api/health` |
| Backend TypeScript | compiles clean (`pnpm run build` → no errors), 25 Vitest tests pass in 4 suites (`auth`, `jwt`, `keycloak-admin`, `keycloak-api`) |
| Backend `dist/` | matches `src` (verified byte-for-byte against a fresh `tsc`); `"prestart": "pnpm run build"` makes `pnpm start` rebuild first (§8.1) |
| Keycloak Admin REST calls | **two transports coexist**: `rests/src/keycloak-api.ts` is the hand-written Admin REST client (service-account token, user/roles/groups/attributes) with local response interfaces; `rests/src/keycloak-admin2.ts` runs on the OpenAPI-generated client `@myapp/keycloak-api` (`keycloak-api/src/api`, gitignored, §8.16). `routes.ts:5-10` imports `buildUserInfo`, `fetchUserProfile`, `toUserProfile`, `listGroups` **from `keycloak-admin2.ts`** (2026-12-11 live run, §8.21); `keycloak-admin.ts` is the hand-written counterpart that `routes.ts` does not import. The OpenAPI-generated types (`rests/src/keycloak-admin-api.d.ts`) were removed on 2026-12-07 |
| Frontend | builds green (`pnpm run build`, `pnpm test` → 7 Vitest tests) — the dependency pins were fixed on 2026-11-27 (§8.2) |
| docker-compose.yml | valid (`docker compose config` exits 0), Keycloak/Postgres/provision/backend/frontend services are consistent; the backend service builds from the repository root with `dockerfile: backend/rests/Dockerfile` (§8.19, §8.21) |
| Frontend Dockerfile | `RUN pnpm run build` is unblocked by the fixed pins (§8.2); verified on 2026-12-11: `docker compose build --no-cache frontend` produces the bundle (258.66 kB raw / 72.08 kB initial transfer) and the nginx container serves `/login` (200) and proxies `/api/` to the backend |
| Keycloak container | starts fine (26.0.8, realm imported) and reports **healthy** — the healthcheck bug (§8.11) is fixed, so `provision` runs and grants the service account `view-users` |
| `GET /api/user-info` | **verified working** — the token carries `sub` (§8.12) and the service account has Admin API read access (§5); 2026-12-11 live run returns alice's full profile, with `groups` listing **every** realm group because `routes.ts:34-50` passes `listGroups()` unfiltered (§8.21, §13 item 3) |
| `GET /api/users/:id`, `/api/health`, 401/403/404 paths | **verified working** on 2026-12-11 against the live stack: `/api/health` 200, 401 `unauthorized`, 403 `forbidden` (bob's token), 404 `not_found` (unknown user and unmatched route), nginx `/api` proxy 200. `/api/users/:id` runs on `keycloak-admin2.ts`, so `roles`/`attributes` come back **empty** (§8.21, §13 items 8/10); `createdAt`/`lastLogin` stay `null` |

---

## 2. Repository map

```
keyclock-demo/
├── docker-compose.yml           # full stack: db, keycloak, provision, backend, frontend
├── .dockerignore                # build-context hygiene for the repo-root backend context (§8.21)
├── AGENTS.md                    # this file (handover)
├── avante.md                    # legacy AI-plugin prompt, superseded (§12)
├── readme.md                    # operator notes (docker compose workflow, dev-server shortcuts)
├── result.md                    # the outgoing engineer's handover report (notes on writing AGENTS.md)
├── package.json               # legacy npm-era root (`@myapp/workspace`), NOT a workspace root (§12)
├── .editorconfig            # 2-space indent, LF, trailing-newline rules for the whole repo
├── .gitignore               # node_modules/ and .playwright-mcp/ (the build-output ignores live in backend/.gitignore, frontend/.gitignore and backend/keycloak-api/.gitignore)
├── infra/
│   ├── myapp-realm.json         # Keycloak realm "myapp" (228 lines) — imported on Keycloak start
│   ├── keycloak-healthcheck.sh  # health probe for the Keycloak container (management port 9000)
│   └── provision-keycloak.sh    # post-import kcadm.sh fixes: redirect URIs, token mappers, service-account grant
├── openapi/                     # vendored Keycloak Admin REST OpenAPI spec (OpenAPI 3.0.3, Apache-2.0)
│   ├── openapi.json             # the spec the generator reads (openapitools.json: inputSpec ../../openapi/openapi.json)
│   ├── clean-openapi.mts       # strips the invalid client-policy fragments from the downloaded document
│   ├── README.md               # provenance and refresh procedure
│   └── package.json  pnpm-lock.yaml  tsconfig.json  (standalone package, pnpm 12.28.0 pin)
├── backend/
│   ├── package.json  pnpm-lock.yaml  pnpm-workspace.yaml  turbo.json  .gitignore  .prettierrc.mjs  .prettierignore
│   ├── openapitools.json  (workspace copy of the generator config)
│   ├── keycloak-api/  workspace package: openapitools.json + openapi-config.yaml + generators/7.28.0.jar (vendored Java generator jar) + src/index.ts + src/api/ (generated by `pnpm run gen:api`, gitignored, §8.16) + dist/ (gitignored) + README.md + package.json + tsconfig.json + turbo.json + eslint.config.ts
│   ├── rests/  the backend package
│   │   ├── src/        server.ts config.ts routes.ts auth.ts jwt.ts keycloak-api.ts keycloak-admin.ts keycloak-admin2.ts errors.ts
│   │   ├── test/       auth.spec.ts jwt.spec.ts keycloak-admin.spec.ts keycloak-api.spec.ts  (Vitest)
│   │   ├── dist/       compiled output (gitignored; `prestart` rebuilds it — see §8.1)
│   │   ├── package.json  vitest.config.mts  eslint.config.ts  tsconfig.json  tsconfig.prod.json  Dockerfile  .env.example  .env (gitignored)
│   │   └── node_modules/  (pnpm, isolated layout with @types hoisted; gitignored)
│   └── node_modules/  (workspace root; gitignored)
└── frontend/
    ├── src/main.ts  src/index.html  src/styles.css
    ├── src/app/       app.component.ts app.component.html app.config.ts app.routes.ts config.ts
    ├── src/app/auth/  keycloak-auth.service.ts auth-guard.ts
    ├── src/app/pages/login/     login.component.ts login.component.html login.component.spec.ts (Vitest)
    ├── src/app/pages/user-info/ user-info.component.ts user-info.component.html user-info.service.ts user-info.service.spec.ts (Vitest)
    ├── angular.json  proxy.conf.json  nginx.conf  Dockerfile  eslint.config.ts  tsconfig*.json  .gitignore  .prettierrc  .prettierignore  pnpm-workspace.yaml  pnpm-lock.yaml
    └── node_modules/  (pnpm 12.23.0, native builds approved; gitignored)
```

Naming conventions that must be preserved:
- `backend/rests/src/*.ts` → `backend/rests/dist/*.js` one-to-one (CommonJS output, `tsc` only).
- `*.spec.ts` is the test file suffix in both halves of the project.
- All realm/client identifiers are prefixed `myapp-` (`myapp-frontend`, `myapp-backend`, `myapp-cli`).
- All Angular components are standalone (no NgModule, no `AppModule`).
- Package manager is **pnpm**: the backend workspace root pins 12.26.0 (`packageManager`, `engines` + `engineStrict` in `backend/package.json`), the frontend pins 12.23.0 (corepack runs each). pnpm 12 reads its layout/build settings from each project's `pnpm-workspace.yaml`, not from `.npmrc`, so keep those files in sync with the toolchain. All toolchain devDependencies (typescript, eslint, prettier, vitest, tsx, rimraf, jiti) live in `backend/package.json` — the workspace root has empty `scripts`, so lifecycle commands run inside `rests/` (or recursively from `backend/` with `pnpm -r`).
- Keycloak **Admin REST** access lives in `backend/rests/src/` as exported functions naming the Keycloak endpoint they call: the hand-written transport `keycloak-api.ts` (`getUser`, `getRealmRoleMappings`, `getUserGroups`, `getUserAttributes`, `getGroups`, `fetchClientRoleMappings`, `getServiceAccountToken`, local response interfaces `KeycloakUser`/`KeycloakGroup`/`KeycloakRole`) and the OpenAPI-client variant `keycloak-admin2.ts` (runs on `@myapp/keycloak-api`). `routes.ts` wires to `keycloak-admin2.ts` plus `keycloak-api.ts:getServiceAccountToken` (§8.16, §8.21). Keep the URL, the path/query parameters and the response type in the source of the hand-written file; the generated client stays a build artifact (gitignored `src/api`). OIDC endpoints (token, discovery, JWKS) are not Admin REST resources and stay plain `fetch`.

---

## 3. Ports and endpoints (the fixed contract)

| Component | URL | Notes |
|---|---|---|
| Keycloak (public) | `http://localhost:8080` | realm: `http://localhost:8080/realms/myapp`; admin console: `/admin`; bootstrap admin `admin`/`admin` |
| Keycloak (management) | port `9000` | health endpoints; used by `infra/keycloak-healthcheck.sh` |
| PostgreSQL | `db:5432` inside the compose network | no published port; credentials `keycloak`/`keycloak`, database `keycloak` |
| Backend REST API | `http://localhost:3000/api` | CORS allows `http://localhost:4200` only |
| Angular SPA | `http://localhost:4200` | container serves port 80; nginx proxies `/api/` to `backend:3000` |

`8080`, `3000` and `4200` are referenced in the realm import, in the frontend config, in the backend config, in `proxy.conf.json` and in `nginx.conf`. Changing one without changing the others breaks the demo.

---

## 4. Request flow (trust boundaries)

```
Browser (Angular SPA, localhost:4200)
   │  OAuth2 authorization code + PKCE, public client "myapp-frontend"
   ▼
Keycloak login form  ──►  access token (RS256, lifespan 300s) kept by keycloak-js
   │  Authorization: Bearer <JWT>
   ▼
Angular UserInfoService ─► nginx (docker) / dev-server proxy (ng serve) ─► GET /api/...
   ▼
Backend (Express 5)
   ├─ auth.ts        reads the Bearer header
   ├─ jwt.ts         verifies signature against Keycloak's JWKS + issuer + audience "myapp-backend"
   ├─ auth.ts        requireRealmRole('user' | 'admin') reads the realmRoles claim
   └─ keycloak-api.ts  uses its OWN service-account token (client_credentials) and calls the
        Keycloak Admin REST API; routes.ts:21 takes this token for /api/health, and
        keycloak-admin2.ts  is what routes.ts imports for the profiles (§8.21): it drives
        the OpenAPI-generated client @myapp/keycloak-api (UsersApi, GroupsApi, Configuration
        carrying the service-account Authorization header) — …/users/{user-id}, …/groups
        keycloak-admin.ts  is the hand-written counterpart (…/users/{user-id},
        …/users/{user-id}/role-mappings/realm, …/users/{user-id}/groups,
        …/users/{user-id}/unmanagedAttributes); routes.ts does not import it
   ▼
JSON response  { …UserInfo }   (errors: { code, message } with 401/403/404/502/500)
```

Two tokens exist and they are not interchangeable:
1. the **user's** access token (audience `myapp-backend`) — proves who the caller is;
2. the **backend's service-account** token — proves the backend is allowed to read Keycloak's Admin API.

The backend never trusts claims from the SPA directly: it re-verifies the JWT cryptographically and fetches the profile from Keycloak (`keycloak-admin.ts:76-94`).

---

## 5. Keycloak realm model — the single most important part of the project

`infra/myapp-realm.json` is imported on every Keycloak start (`command: ["start", "--import-realm"]` in docker-compose.yml:24).

**Clients**
| clientId | type | purpose |
|---|---|---|
| `myapp-frontend` | public, standard flow, no direct grants | the Angular SPA |
| `myapp-backend` | confidential, `serviceAccountsEnabled: true`, secret `myapp-backend-service-account-secret` | the REST API + its service account |
| `myapp-cli` | confidential, `directAccessGrantsEnabled: true`, secret `myapp-cli-secret` | curl/password-grant testing only; **the SPA never uses it** |

**Realm roles:** `user`, `admin`.
**Users:** `alice` (Alice Anderson, roles `user` + `admin`, password `Alice123!`, attribute `department=Finance`) and `bob` (roles `user`, password `Bob12345!`, `department=Operations`).
**Groups:** `MyApp users` (id `users`, role `user`), `MyApp administrators` (id `admins`, roles `user`+`admin`), `backend-service-accounts` (no id, no members — inert).

**Client scope `myapp-backend-audience`** (lines 174–211) is the linchpin. It is listed in `defaultDefaultClientScopes` (line 220), so **every** access token issued in this realm carries:
- `aud: ["myapp-backend"]` — via the `oidc-audience-mapper` — required by `jwt.ts:70-73`, otherwise `verifyAccessToken` throws 403;
- `realmRoles: [...]` as a **flat** claim — via `oidc-usermodel-realm-role-mapper` with `claim.name: "realmRoles"` — required by `auth.ts:46`, otherwise every role check fails.

If you create a new realm, a new client, a new scope, or remove this scope from the defaults, the backend stops authenticating. Always re-import the realm after edits.

**Built-in client scopes exist after startup, not at import time.** Verified in the Keycloak startup log: twelve warnings of the form `Referenced client scope 'profile' doesn't exist` (profile, email, roles, web-origins, acr, basic, offline_access, microprofile-jwt, phone, address, organization) — they are referenced in `defaultDefaultClientScopes`/`defaultOptionalClientScopes` (lines 213–228) but do not exist at import time. Keycloak 26 creates them during startup provisioning, so once the realm is up it holds eleven scopes: `profile`, `email`, `roles`, `web-origins`, `acr`, `basic`, `offline_access`, `microprofile-jwt`, `phone`, `address`, `organization` plus `myapp-backend-audience` (verified with `kcadm.sh get client-scopes -r myapp`).
A live access token for alice (password grant via `myapp-cli`) carries `scope: "email profile myapp-backend-audience"` and the claims `sub`, `preferred_username`, `name`, `email`, `locale`, `acr` — `routes.ts:31` needs `sub`, `jwt.ts` needs `aud`, `auth.ts:46` needs `realmRoles`. `/realms/myapp/protocol/openid-connect/userinfo` returns an **empty body** (verified): the profile claims live in the token, not in the userinfo endpoint, so the SPA cannot read claims from it (§8.9).

**The provisioning service in docker-compose.yml (lines 49–56)** is not optional: Keycloak creates the service-account user (`service-account-myapp-backend`) when the client is imported, and realm-import JSON cannot express its role mappings, so a `kcadm.sh` step is required. It runs `infra/provision-keycloak.sh`, verified on a live Keycloak 26.0.8:
- fixes the SPA's redirect URIs (adds `http://localhost:4200/`, keeps the registered ones);
- adds the `sub`, `preferred_username` and `email` protocol mappers to `myapp-backend-audience` (idempotent: mappers already present are preserved);
- grants the service account `realm-management` → **`view-users`** (read-only).

The **realm role `admin`** (the grant this compose file used before the handover) grants **nothing** to the Admin REST API: it is a plain, non-composite role, `/admin/realms/myapp/users` returns **403** for a token holding it, and `/api/user-info` / `/api/users/:id` fail with `502 keycloak_upstream_error`. Alice's own token (realm `admin`) is also rejected by the Admin API — the realm's `admin` role is not Keycloak's built-in composite `admin` role. With `view-users`, `/admin/realms/myapp/users/{id}`, `…/role-mappings/realm`, `…/groups` and `…/unmanagedAttributes` all return 200, and `/api/user-info` / `/api/users/:id` return real profiles. `manage-users` is the write-access equivalent; the backend only reads, so `view-users` is the right grant (§9). The grant persists across `docker compose restart keycloak` (the realm re-import does not remove role mappings that are not in the JSON) — verified.

**Keycloak 26 specifics that changed the code:**
- no `/realms/{realm}/token` shorthand → `keycloak-api.ts:67-98` (`getServiceAccountToken`) uses `/protocol/openid-connect/token`;
- no built-in master-realm `admin` user → bootstrap via `KC_BOOTSTRAP_ADMIN_USERNAME` / `KC_BOOTSTRAP_ADMIN_PASSWORD`;
- health endpoints live on the management port (9000) and the image has no `curl` → `infra/keycloak-healthcheck.sh` uses bash's `/dev/tcp`.

---

## 6. Backend module map

| File | Responsibility | Key symbols |
|---|---|---|
| `backend/rests/src/config.ts` | env-driven config with docker-compose defaults | `config` (port, keycloakUrl, realm, backendClientId, backendClientSecret, allowedOrigins) |
| `backend/rests/src/errors.ts` | canonical API error type + factories | `ApiError` (status, code, message); `unauthorized`/`forbidden`/`notFound`/`upstreamError` |
| `backend/rests/src/jwt.ts` | OpenID discovery (cached), remote JWKS (cached per URI), JWT verification, role helpers | `loadOpenIdConfig`, `warmUpOpenIdConfig`, `getJwks`, `verifyClaims`, `verifyAccessToken`, `extractRealmRoles`, `hasRealmRole` |
| `backend/rests/src/auth.ts` | Express middleware; attaches verified claims to `req.authClaims` (module augmentation) | `requireAuth`, `requireRealmRole(role)` |
| `backend/rests/src/keycloak-api.ts` | hand-written transport for the Admin REST API: one function per Keycloak endpoint, cached service-account token (10 s margin), URL/query builder, status → `ApiError` mapping, 401 refresh-and-retry, local response interfaces | `KeycloakRole`/`KeycloakGroup`/`KeycloakUser`, `AdminQuery`, `getServiceAccountToken`, `invalidateServiceAccountToken`, `adminGet`, `usersPath`, `getUser`, `getRealmRoleMappings`, `getUserGroups`, `getUserAttributes`, `getGroups`, `fetchClientRoleMappings` |
| `backend/rests/src/keycloak-admin.ts` | profile assembly (representation + realm roles + groups + attributes) and response shaping, on the hand-written transport | `KeycloakUserProfile`, `UserInfo`, `UserProfile`, `fetchUserProfile`, `listGroups`, `isoTimestamp`, `buildUserInfo`, `toUserProfile` (not imported by `routes.ts`, §8.21) |
| `backend/rests/src/keycloak-admin2.ts` | the same assembly/shaping on the OpenAPI-generated client (`Configuration` + `UsersApi` + `GroupsApi` from `@myapp/keycloak-api`) — the variant `routes.ts` imports | `fetchUserProfile`, `listGroups`, `buildUserInfo`, `toUserProfile` |
| `backend/rests/src/routes.ts` | the three endpoints | `apiRouter` |
| `backend/rests/src/server.ts` | logging, error handler, `createApp()` (exported for tests), `main()` | `createApp`, `errorHandler` |

Endpoint contract (all under `/api`):
- `GET /api/health` — unauthenticated. Returns `{ status:'UP', keycloak, realm }`. **It fetches the backend's service-account token first** (`routes.ts:20` → `keycloak-api.ts:67-98`), so it fails with 502 `keycloak_upstream_error` when Keycloak rejects the client-credentials request, and 500 when Keycloak is unreachable. Note that it returns UP even when the Admin API is unusable (§5) — token issuance and Admin API permission are separate things.
- `GET /api/user-info` — `requireAuth` + `requireRealmRole('user')`. Profile assembled from claims + the Admin REST endpoints in `keycloak-api.ts`; group memberships come from `…/users/{user-id}/groups`, not from the token (§8.5).
- `GET /api/users/:id` — `requireAuth` + `requireRealmRole('admin')`. Admin lookup of any realm user. Its `roles`, `groups` and `attributes` are real (read from dedicated endpoints, §8.13); `createdAt`/`lastLogin` stay `null`.

Error contract (never change the shape): `{ "code": <string>, "message": <string> }` with
401 `unauthorized`, 403 `forbidden`, 404 `not_found`, 502 `keycloak_upstream_error`, 500 `internal_error`, 404 `not_found` for unmatched routes (`server.ts:27`).

Express 5 (`express ^5.1.0`) is used deliberately: it catches rejected promises from async middleware, so async middleware that throws `ApiError` is handled by `errorHandler` without extra wrapping.

---

## 7. Frontend module map

Angular **22**, standalone components, signals, **zoneless change detection** (`app.config.ts:20`), functional guards via `canMatch`, `provideHttpClient()` (the fetch-based interceptor is not enabled), app bootstrap via `provideAppInitializer` (`app.config.ts:23`) so Keycloak is initialized before the first navigation.

| File | Responsibility |
|---|---|
| `frontend/src/app/config.ts` | hardcoded Keycloak URL/realm/clientId + `API_BASE_URL = '/api'` |
| `frontend/src/app/auth/keycloak-auth.service.ts` | `Keycloak` instance, signals `authenticated`/`accessToken`, computed `claims`, `init()`, `login()`, `logout()`, `ensureValidToken()` (refreshes when the token expires within 30s), `decodeJwt()` |
| `frontend/src/app/auth/auth-guard.ts` | `authenticatedGuard` (→ `/login` when anonymous), `anonymousGuard` (→ `/user-info` when logged in) |
| `frontend/src/app/app.routes.ts` | `login`, `user-info` (lazy `loadComponent`), `''` → `user-info`, `**` → `user-info` |
| `frontend/src/app/app.component.ts` + `app.component.html` | header with the logged-in username + sign-out button |
| `frontend/src/app/pages/login/login.component.ts` + `login.component.html` | signal form (email + password ≥8 chars) whose **only** effect is `auth.login()` on a valid submission (see §8.3) |
| `frontend/src/app/pages/user-info/user-info.component.ts` + `user-info.component.html` | loading/error/ready states, profile card, roles/groups badges, identity-provider card |
| `frontend/src/app/pages/user-info/user-info.service.ts` | `getUserInfo()`, `getUserById()`; attaches `Authorization: Bearer` |
| `frontend/src/app/pages/user-info/user-info.service.spec.ts` | Vitest test with a fake Keycloak service and an HTTP interceptor stub |

Response shape `UserInfo` is duplicated in two places and must stay in sync:
`frontend/src/app/pages/user-info/user-info.service.ts:8-26` and `backend/rests/src/keycloak-admin.ts:32-50`. The shape of `GET /api/users/:id` is `UserProfile` (`backend/rests/src/keycloak-admin.ts:53-67`); the frontend has no matching type yet (§8.4).

---

## 8. Known blockers, bugs and gotchas
Items 8.1, 8.2, 8.11, 8.12, 8.13, 8.14, 8.15, 8.16, 8.17, 8.18, 8.19, 8.20 and 8.21 were reproduced by running the build, the toolchain (npm and pnpm), `ng test`, `pnpm test` and a live Keycloak 26.0.8; 8.15 was reproduced in a browser against `ng serve`; 8.18 and 8.19 were reproduced on 2026-12-08 (`pnpm install`, `vitest run`, `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check`, `pnpm run build`, `docker compose config`, `docker compose build backend`, `docker build -f rests/Dockerfile`); 8.20 was reproduced on 2026-12-09 by running `pnpm run gen:api` twice, `pnpm run format:check` and a strict `tsc` pass over the generated sources; 8.21 was reproduced on 2026-12-11 by running `docker compose build backend` (before and after the fix), `docker compose build --no-cache frontend` and `docker compose up -d --build` against the live stack. Items 8.3–8.10 are findings from reading the code and the realm/config files; 8.6 is documented Keycloak behavior that this realm's JSON does not implement.

### 8.1 `backend/dist/` drifts from `src` — it was broken against Keycloak 26
`dist/keycloak-admin.js` was built at 10:28 while `src/keycloak-admin.ts` was last edited at 14:14. The compiled file still called the removed Keycloak shorthand `/realms/myapp/token`; the source uses `/realms/myapp/protocol/openid-connect/token`.
**Symptom:** `pnpm start` (`node dist/server.js`) fails with `502 keycloak_upstream_error`, and `/api/health` is useless.
**I rebuilt `dist/` during this handover, so it currently matches `src` (verified byte-identical to a fresh `tsc` run).** The drift will reappear as soon as anyone edits `src` without rebuilding.
**Rule:** `pnpm run build` before every `pnpm start`. `dist/` is gitignored; treat it as disposable, never as source. **Fixed (2026-12-03):** `backend/package.json` has `"prestart": "pnpm run build"`, so `pnpm start` rebuilds first (verified: `pnpm start` runs `tsc`, then `node dist/server.js`, and `/api/health` answers 200).

### 8.2 The frontend toolchain is pinned to versions that cannot build
`frontend/package.json` declares `typescript: ~5.9.2` and `vitest: ^0.1.6`.
- Angular 22 (`@angular/build` / `@angular/compiler-cli`) peer-requires **TypeScript `>=6.0 <6.1`** — `pnpm run build` fails with: `The Angular Compiler requires TypeScript >=6.0.0 and <6.1.0 but 5.9.3 was found instead.`
- `@angular/build:unit-test` peer-requires **vitest `^4.0.8 || ^5.0.0`**. `vitest@0.1.6` does not exist in the npm registry (pnpm resolves it to `0.1.27`).
- The npm lockfile is gone after the pnpm migration (2026-11-26): `frontend/pnpm-lock.yaml` is committed and `pnpm install` completes cleanly — the peer conflicts are warnings, not `ERESOLVE` aborts.

**Fixed (2026-11-27):** `frontend/package.json` pins `typescript ^6.0.0` and `vitest ^5.1.2` (installed 6.0.3 and 5.1.2); `pnpm install`, `pnpm run build` and `pnpm test` are green, and `frontend/Dockerfile`'s `RUN pnpm run build` is unblocked (the image build itself has not been run).

### 8.3 The login form collected credentials that were never used (fixed)
`login.component.ts` used to build a signal form (`form()` with `required`/`email`/`minLength` rules) whose submission discarded the values and called `auth.login()`, sending the browser to Keycloak's own login page. Users typed a password into a form that did nothing, then had to type it again on Keycloak's page.
**Fixed (commit `937f64a`):** the form is gone. `login.component.html` is a card with one button ("Sign in with Keycloak") that calls `auth.login()`; `login.component.spec.ts` covers the guards around the page. Do not implement a password grant here — that is `myapp-cli`'s purpose and it is a deliberate anti-pattern.

### 8.4 `GET /api/users/:id` returns a different shape than its TypeScript type claims
The backend returns `toUserProfile()` (`backend/rests/src/keycloak-admin.ts:139-162`): `id`, `username`, `fullName`, `firstName`, `lastName`, `email`, `emailVerified`, `enabled`, `roles`, `groups`, `attributes`, `createdAt`, `lastLogin`.
The frontend types the call as `Promise<UserInfo>` (`user-info.service.ts:48`), which promises `sub`, `authTime`, `locale`, `audience`, `keycloakUrl`, `accountUrl` — fields the backend never sends.
Nothing in the UI consumes `getUserById` yet; when the admin page is built (§13 item 9), introduce a `UserProfile` interface mirroring `backend/rests/src/keycloak-admin.ts:53-67`.

### 8.5 `groups` comes from the Admin API now; `locale` is a claim
`buildUserInfo` reads `claims.locale` (`backend/rests/src/keycloak-admin.ts:131`). Keycloak writes `groups` in the JWT only under the **`microprofile-jwt`** optional scope, so `routes.ts:35` takes the memberships from the Admin API operation `…/users/{user-id}/groups` (the §8.13 fix) — group data is real, not a claim. Verified live: alice and bob are **members of no group**, so `/api/user-info` reports `"groups":[]` even though the realm has three groups (`users`, `admins`, `backend-service-accounts`); the realm JSON never assigned the users to groups (§8.6).
`locale` is populated in the current realm (alice's token carries `locale: "en"`), so the UI shows it; without the **`organization`** scope it is `null` ("—" in the template). The Vitest fixture (`user-info.service.spec.ts:17-18,23`) pretends groups/locale are populated.
**Remaining work:** assign users to groups (§13 item 10) and, if memberships should be read from the token, request the optional scopes explicitly in `keycloak.login({ scope: 'microprofile-jwt organization' })`.

### 8.6 The `defaultGroup` group attribute does nothing
The realm JSON marks group "MyApp users" with attribute `defaultGroup: ["true"]` (lines 85-89). Keycloak's default-group mechanism is a **realm-level** attribute `defaultGroup` pointing at a group id, not an attribute on a group. New users created through the admin console are therefore not added to any group.
**Fix:** add `"attributes": { "defaultGroup": ["users"] }` to the realm object in `infra/myapp-realm.json`.

### 8.7 Misleading comment in `jwt.ts` (fixed) and the frontend fixture (open)
The comment in `jwt.ts` used to say Keycloak writes `aud: ["myapp-backend"]` "when the user holds the `myapp-backend-audience` realm role". **Fixed:** `jwt.ts:70` now reads "The myapp-backend-audience client scope adds the API audience to tokens" — there is no such realm role (`myapp-realm.json:9-18` defines only `user` and `admin`) and the audience comes from the **client scope's protocol mapper**. The Vitest fixture (`frontend/src/app/pages/user-info/user-info.service.spec.ts:17`) still lists `myapp-backend-audience` in `roles`; correct it before someone builds role logic on it.

### 8.8 Dead code to be aware of
- `backend/rests/src/config.ts:29-31` — the `if (!config.backendClientSecret)` guard never fires because the default value is non-empty. It only fires if someone sets `KC_BACKEND_CLIENT_SECRET=` to an empty string.
- `backend/rests/src/jwt.ts:94-103` — `extractRealmRoles`/`hasRealmRole` are used **only** by `test/jwt.spec.ts`; `auth.ts:46` reads `claims.realmRoles` inline. If you extend role checks, use the helpers and make `auth.ts` consistent.
- Realm JSON client roles (`myapp-backend` → `admin`, lines 20-26) and group `backend-service-accounts` (lines 104-109) are declared but unused by any code path.
- `backend/rests/Dockerfile` (the build context is `backend/`, so docker-compose names the Dockerfile explicitly, §8.19) runs `pnpm install --frozen-lockfile` (dev deps included) in the build stage, then `pnpm install --frozen-lockfile --prod` in the runtime stage — intentional, two installs; each stage starts with `corepack enable` so the `packageManager` pin picks pnpm 12.26.0. Verified: the image builds (`docker compose build backend` re-run 2026-12-08) and the container serves `/api/health`.

### 8.9 Unicode bug in the JWT decoder
`keycloak-auth.service.ts:85-88` (`decodeJwt`) decodes the payload with `atob`, which fails for non-Latin1 bytes (Cyrillic, accented names). Real users in a government deployment will hit this.
**Fix:** decode with base64url → bytes → `new TextDecoder('utf-8').decode(...)`. Do not switch to Keycloak's `/realms/myapp/protocol/openid-connect/userinfo` — that endpoint returns an **empty body** in this realm (§5), so the claims have to come from the token.

### 8.10 docker-compose gaps
- `backend` has **no healthcheck**, even though `/api/health` exists and its comment claims it is "used by docker healthchecks" (`routes.ts:13`). `frontend`'s `depends_on: backend` is unconditional.
- `provision` has no restart/health policy: if Keycloak is unhealthy the provisioning step is skipped, and the 502 symptom of §5 reappears.
- Postgres has no published port; you cannot inspect it from the host without `docker compose exec db psql`.

### 8.11 The Keycloak healthcheck never passes (verified, and it blocks the whole stack)
`infra/keycloak-healthcheck.sh` line 5 sends a CRLF HTTP request; line 6 reads the status line with `read -t 10 status`, which **keeps the trailing `\r`** (verified with `od`: `H T T P / 1 . 1   2 0 0   O K \r`), so line 7's `[ "$status" = "HTTP/1.1 200 OK" ]` is false. Keycloak is genuinely UP — `curl` on port 9000 inside the container returns `HTTP/1.1 200 OK` with `{"status":"UP"}` — yet the probe reports exit 1 every time and the container stays `unhealthy`.
**Chain reaction:** `provision` has `depends_on: keycloak: condition: service_healthy` → it never runs → the service account is never granted anything → every Admin API call is 403 → `/api/user-info` and `/api/users/:id` return 502.
**Verified fix (tested in the container, exit 0):**
```bash
#!/bin/bash
exec 3<>/dev/tcp/localhost/9000 || exit 1
printf 'GET /health/ready HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n' >&3
read -t 10 status <&3
status=${status%$'\r'}          # strip the carriage return from the HTTP status line
[ "$status" = "HTTP/1.1 200 OK" ]
```
**Fixed:** `infra/keycloak-healthcheck.sh` now strips the carriage return (`[ "${status%$'\r'}" = "HTTP/1.1 200 OK" ]`); verified inside the running container (exit 0) and `docker compose ps` reports `keycloak` as healthy, so `provision` runs.

### 8.12 Tokens used to have no `sub` claim (fixed — keep the mappers)
`routes.ts:31` does `fetchUserProfile(claims.sub as string)`, so `sub` has to exist. **Fixed (2026-11-27, re-verified 2026-12-03):** `infra/provision-keycloak.sh` adds `sub`, `preferred_username` and `email` mappers to the `myapp-backend-audience` scope, and Keycloak 26 creates the built-in scopes at startup (§5). A live access token for alice (password grant via `myapp-cli`) decodes to:
```json
{"exp":…,"iat":…,"jti":…,"iss":"http://localhost:8080/realms/myapp","aud":"myapp-backend","sub":"alice","typ":"Bearer","azp":"myapp-cli","sid":"…","acr":"1","realm_access":{"roles":["admin","user"]},"scope":"email profile myapp-backend-audience","realmRoles":["admin","user"],"email_verified":false,"name":"Alice Anderson","preferred_username":"alice","locale":"en","given_name":"Alice","family_name":"Anderson","email":"alice@xx.com"}
```
`/api/user-info` returns 200 with the full profile (§11) and the SPA header (`app.component.ts:12`) shows `preferred_username`.
**Gotchas that remain:**
- the realm in the running volume diverges from `infra/myapp-realm.json` because `--import-realm` skips an existing realm (`infra/provision-keycloak.sh:21-22`, and the demo-data note in `readme.md`): alice's live email is `alice@xx.com` and unverified, and her attributes are set live, not by the JSON. Reset with `docker compose down -v && docker compose up -d`, then `docker compose up --force-recreate provision`;
- if the `sub` mapper is ever removed, `/api/user-info` answers `404 {"code":"not_found","message":"User \"undefined\" not found in realm \"myapp\"}` (the error contract holds); resolving the subject from the session (`sid`) is still an option, but Keycloak's `userinfo` endpoint is empty in this realm (§5).

### 8.13 `GET /api/users/:id` used to report no roles, attributes, createdAt or lastLogin (fixed)
`toUserProfile` used to read `user.clientRoleMappings`, `user.attributes`, `user.createdTimestamp`, `user.lastAccess`; Keycloak 26's **single-user representation** (`GET /admin/realms/myapp/users/{id}`) carries none of them — verified with `jq keys`: the payload has only `access`, `disableableCredentialTypes`, `email`, `emailVerified`, `enabled`, `firstName`, `id`, `lastName`, `notBefore`, `requiredActions`, `totp`, `username`. The old `clientRoleMappings` fallback silently yielded `[]` and realm roles were never read, so every `/api/users/:id` response showed `"roles":[]`, `"attributes":{}`, `"createdAt":null`, `"lastLogin":null` — even for alice, who holds `user` and `admin`.
**Fixed (2026-12-03):** `fetchUserProfile` (`keycloak-admin.ts:71-90`) calls four OpenAPI operations in parallel — `…/users/{user-id}`, `…/role-mappings/realm`, `…/users/{user-id}/groups`, `…/users/{user-id}/unmanagedAttributes` — and the response carries real data (verified live): alice → `roles: ["user","admin"]`, `department=Finance`; bob → `roles: ["user"]`, `department=Operations`.
**Open:** `createdAt` stays `null` (the representation has no `createdTimestamp` and the Admin API has no endpoint for it) and `lastLogin` stays `null` (`lastAccess` lives on the sessions resource `…/users/{user-id}/sessions`). Client role mappings are unreachable: `fetchClientRoleMappings` is exported, but it needs the client **UUID** ("client id, not clientId!") and with `view-users` the service account's `GET /admin/realms/myapp/clients` returns `[]` (permission-filtered) — verified live (§8.16).

### 8.14 pnpm's isolated layout hides `express-serve-static-core` from the type augmentation (verified, fixed in place)
`auth.ts:5` declares `declare module 'express-serve-static-core'` to attach `authClaims` to Express's `Request`. npm's flat `node_modules` made that module resolvable from the project root, so it worked. pnpm's default `isolated` linker keeps `@types/express-serve-static-core` inside `node_modules/.pnpm`, so `tsc` silently drops the augmentation and every `req.authClaims` access fails with **TS2339** — `pnpm run build` fails and `auth.spec.ts` fails with 5 of 8 tests.
**Fix in place:** `backend/pnpm-workspace.yaml` sets `publicHoistPattern: ["*types*"]`, hoisting all `@types/*` packages into the root `node_modules`. Verified: `pnpm run build` compiles clean and all 8 Jest tests pass, with the source code unchanged. **After the 2026-12-08 Vitest migration (§8.18)** the hoist pattern is still what makes `express-serve-static-core` resolvable for `pnpm run build` and for `pnpm exec tsc -p tsconfig.json --noEmit` (the strict type-check of `src` + `test`, §11); the suites import `describe/it/expect/vi` from `vitest` directly, so no hoisted runner types (`@types/jest`) are required any more — that dependency was the reason the relocated Jest suite broke.
Do not "fix" this by rewriting the augmentation to target `'express'` — the Router handler types come from `express-serve-static-core`, so that only patches `auth.ts` and leaves `routes.ts` broken.

### 8.15 `KeycloakAuthService.init()` never initializes the Keycloak client (verified in the browser, kills the login path)
`keycloak-auth.service.ts:23-27` constructs `new Keycloak({...})` and sets `authenticated = false`, but never calls `this.keycloak.init(...)`. `keycloak-js` only populates `realm`, `authUrl` and the token state inside `init()`, so:
- `auth.claims()` is permanently `undefined` → the header shows no username (and §8.12 makes it blank for a second reason);
- pressing "Sign in" with a valid form throws `TypeError: Cannot read properties of undefined (reading 'login')` at `keycloak-js/lib/keycloak.js:1289` — reproduced in a browser against `ng serve`. The SPA never reaches Keycloak's login page, so the demo's whole login path is dead and `/user-info` is unreachable.

**Fixed (commit `937f64a`):** `init()` calls `await this.keycloak.init({ onLoad: 'check-sso', redirectUri: `${window.location.origin}/`, checkLoginIframe: false })` before setting `authenticated`/`accessToken`, and wires `onAuthLogout`, `onAuthRefreshSuccess` and `onAuthRefreshError` to the signals. `check-sso` restores an existing session silently, which is what lets the SPA land on `/user-info` after Keycloak redirects back. `init()` is invoked from `provideAppInitializer` (`app.config.ts:18`), so it must finish before the first navigation.

### 8.16 What the vendored OpenAPI spec is and is not (changed 2026-12-07)
- The OpenAPI-driven Admin API support the previous handover described (`ADMIN_OPERATIONS`, the generated `src/keycloak-admin-api.d.ts`, the `gen:api` script) **was removed**: `backend/rests/src/keycloak-api.ts` is now a hand-written Admin REST client — one exported function per Keycloak endpoint, its path, query parameters and response interface declared in the source. `backend/rests/src/keycloak-admin-api.d.ts` is deleted and nothing imports it.
- The vendored document lives at `openapi/openapi.json` (repository root) and is **reference only** for reading; the generator reads it as `inputSpec` (`backend/keycloak-api/openapitools.json`). Keycloak publishes the Admin REST API OpenAPI document as a **preview** feature, served only at `https://www.keycloak.org/docs-api/latest/rest-api/openapi.json` (OpenAPI 3.0.3, Apache-2.0); version-pinned URLs (`docs-api/26.0/…`) return **404**. Provenance and refresh procedure: `openapi/README.md`.
- The spec covers `{base url}/admin/realms` only. The OIDC endpoints the backend also uses — the token endpoint in `getServiceAccountToken` (`keycloak-api.ts:67-93`) and the discovery/JWKS in `jwt.ts` — were never in the spec, so they stay plain `fetch`.
- The spec declares `GET /admin/realms/{realm}/users/{user-id}` as 200/403; the live server answers **404** for an unknown user. `assertOk` (`keycloak-api.ts:134-150`) maps 404 → `not_found` anyway, so the §6 error contract is preserved.
- Keycloak's `UserRepresentation.groups` is an array of group **ids** (strings). `KeycloakUserProfile.groupMembers` holds full group representations, so the two must not be conflated (`keycloak-admin.ts:20-27`).
- The `backend/keycloak-api/` package generates the `typescript-fetch` client (`pnpm run gen:api` → `keycloak-api/src/api`, gitignored) that `keycloak-admin2.ts` runs on (§8.21); `rests/` imports it as `@myapp/keycloak-api` (`workspace:*`). `gen:api` ends with `pnpm run format:api`, which Prettier-formats the generated `.ts` files to `backend/.prettierrc.mjs` (§8.20). When the spec is refreshed, regenerate, rebuild both packages, re-check the hand-written paths, query names and response fields against the spec, and re-run `pnpm -r test`.

### 8.17 Lint/format rules after the OpenAPI removal (verified 2026-12-07)
`src/keycloak-admin-api.d.ts` — machine output whose index signatures (`{ [key: string]: … }`) tripped `@typescript-eslint/consistent-indexed-object-style` — is deleted, so `backend/rests/eslint.config.ts` has no generated-file exception: it ignores `dist/**`, `node_modules/**` and its own file. The config lives in `rests/` because ESLint 10 resolves `files` patterns relative to the config file, and the lint/format scripts run from `rests/`. `pnpm run lint` reports 0 problems and `pnpm run format:check` exits 0. `backend/keycloak-api/eslint.config.ts` ignores `src/api/**` (the generated client) in addition to `dist/**`, `node_modules/**` and its own file. The vendored `openapi/openapi.json` is outside the format globs, so Prettier never reformats it.

### 8.18 Jest → Vitest (fixed 2026-12-08, verified)
The backend suite ran on Jest + ts-jest. When the toolchain moved to the workspace root (2026-12-07) two things broke: ts-jest no longer saw the hoisted `@types/jest`, so every suite failed to compile (`TS2593: Cannot find name 'it'`), and TypeScript 6.0.3 rejected the tsconfig's `moduleResolution: "node"` (`TS5107`), so `pnpm run build` stopped working.
**Migration (2026-12-08):**
- `vitest ^5.1.2` (installed 5.1.2, the same pin the frontend uses) replaces `jest`, `ts-jest` and `@types/jest` in `backend/package.json`;
- `backend/rests/vitest.config.mts` — node environment, `include: ['test/**/*.spec.ts']`, `globals: false`. The `.mts` extension is deliberate: `rests/` is CommonJS, and a `.ts` config makes Vite's native config loader warn ("(!) Your Vite config uses features that are unsupported by `configLoader: 'native'` — ESM syntax in a file loaded as CommonJS");
- every suite imports `describe/it/expect/vi` from `vitest` explicitly and mocks with `vi.fn()` (the `NextFunction` stand-in in `auth.spec.ts`, the fetch recorder in `keycloak-api.spec.ts`); Vitest's mock matchers (`toHaveBeenCalled`, `toHaveBeenCalledTimes`), `it.each` (including the `%j` title specifiers) and `rejects.toMatchObject` behave the same as Jest's, so the assertions are unchanged;
- `tsconfig.json` carries `"ignoreDeprecations": "6.0"` so the CommonJS layout compiles under TS 6.0.3 (§14);
- `tsconfig.test.json` is no longer a transform config — its remaining job was the strict type-check of `src` + `test` via the `pnpm run typecheck` script; the file was deleted in the 2026-12-11 cleanup (§8.21), so that check is `pnpm exec tsc -p tsconfig.json --noEmit` (`rests/package.json` has no `typecheck` script);
- `jest.config.js` is deleted, the `test` script is `vitest run`, and the format globs list `vitest.config.mts` in its place (§11).
Verified: 25 tests in 4 suites pass in ~0.2 s (Vitest bundles the suites with esbuild, no ts-jest), `pnpm run lint`, `pnpm run format:check` and `pnpm run build` are green, the strict type-check `pnpm exec tsc -p tsconfig.json --noEmit` exits 0, and `dist/` is byte-identical to a fresh `tsc -p tsconfig.prod.json` (§8.1, §8.21).
**Side effect on §11:** the workspace root's `scripts` is empty, so `pnpm test` from `backend/` fails with `ERR_PNPM_NO_SCRIPT` — run the suite inside `rests/`, or from `backend/` with `pnpm -r test`.

### 8.19 docker-compose's Dockerfile pointer (fixed 2026-12-08, verified)
`backend/Dockerfile` moved into `backend/rests/` during the 2026-12-07 restructuring, but `docker-compose.yml`'s `build: ./backend` implies a Dockerfile at the context root. `docker compose config` does not notice (it validates YAML only), and `docker compose build backend` fails with `unable to prepare context: unable to evaluate symlinks in Dockerfile path`.
**Fix:** the `backend` service declares `build: { context: ./backend, dockerfile: rests/Dockerfile }`. Verified: `docker compose config` exits 0, `docker compose build backend` builds the image, and `docker build -f rests/Dockerfile -t myapp-backend .` from `backend/` produces the same image (both install stages run under corepack + pnpm 12.26.0). **Superseded on 2026-12-11:** the context is the repository root and the Dockerfile is `backend/rests/Dockerfile` (§8.21), because the backend build needs `openapi/openapi.json` to generate `@myapp/keycloak-api`.

### 8.16 The generated Keycloak Admin REST API client (`backend/keycloak-api/`) — verified
Added 2026-12-07. The backend's Admin API profile assembly (`keycloak-admin2.ts`, the variant `routes.ts` imports) runs on a client generated by **`@openapitools/openapi-generator-cli` 2.44.0** (generator jar 7.28.0, template `typescript-fetch`) from the vendored spec `openapi/openapi.json` (Keycloak 26.0.8, OpenAPI 3.0.3, pinned to the stack's Keycloak version; see `openapi/README.md`). Facts verified by running `pnpm run gen:api`, `pnpm run build`, `pnpm -r test`, `pnpm -r run lint`, and a live Keycloak 26.0.8 with the built Docker image:

- **`skipValidateSpec: true` is mandatory.** The Keycloak spec is invalid OpenAPI (`ClientPolicyConditionRepresentation.items` / `ClientPolicyExecutorRepresentation.items`); generation aborts without the flag. Client-policy representations are never used by this backend.
- **`apis/RealmsAdminApi.ts` and the generated `index.ts`/`apis/index.ts` are excluded** via `openapiGeneratorIgnoreList` in `openapitools.json`. The deprecated `/admin/realms/{realm}/testSMTPConnection` operation has an inline request body; the generator imports a model named after the operation (`AdminRealmsRealmTestSMTPConnectionPostRequest`) that it never writes → TS2307 in that file. The `Realms Admin` tag is unused by the backend; `keycloak-api/index.ts` is the hand-written barrel listing the 20 generated API classes.
- **The package's tsconfig relaxes `noUnusedLocals`/`noUnusedParameters`** — unused model-converter imports are inherent to the `typescript-fetch` template (the generator's own tsconfig disables them too). Do not tighten it; generated code lives outside `src/` so the root strict config never sees it.
- **Generated quirks to know:** `ResponseError` exposes the HTTP status as `err.response.status` (not `err.status`); path parameters are camel-cased (`{user-id}` → `userId`); `Configuration.basePath` is the Keycloak URL and `configuration.headers` is merged into every request (that's how the service-account `Authorization` header is injected); the spec declares no OAuth2 schemes, so authentication must come from config headers.
- **The spec omits fields Keycloak 26 returns** (AGENTS.md §8.13): `UserRepresentation` has no `lastAccess`/`lastLogin`; `GET /admin/realms/{realm}/users/{id}` returns no `realmRoles`, `clientRoles`, `attributes`, `createdTimestamp`. `KeycloakUser` extends `UserRepresentation` with `lastLogin?: number` to keep the backend's original response semantics; `toUserProfile` therefore still reports empty `roles`/`attributes`/`createdAt`/`lastLogin` (§8.13 unchanged, fix item 8 in §13 still open).
- **`pnpm run gen:api` requires Java** (the jar runs it). `node:24.18-alpine` ships no Java, so the backend image installs `openjdk17-jre-headless` in the build stage and generates `src/api` inside the image (§8.21); the generator jar 7.28.0 is vendored at `backend/keycloak-api/generators/7.28.0.jar` (committed), so generation runs offline with no network. Verified: the image builds and the container serves `/api/health`, `/api/users/:id` (200 with `enabled`, roles/attributes/createdAt/lastLogin empty as §8.13) and `/api/user-info` (200 with `sub`, roles, groups, locale, audience) on the live stack, and the 401/403/404/502 error contract is unchanged.
- **Workspace wiring:** `pnpm-workspace.yaml` declares `packages: [keycloak-api]`; `backend/rests/package.json` depends on `@myapp/keycloak-api: workspace:*`; the workspace root's `build` is `turbo run build`, which runs `gen:api` → `build` in `keycloak-api` (tsc → `dist/js` + `dist/types`) → `build` in `rests` (tsc -p tsconfig.prod.json → `dist/`), with `lint` and `test` as prerequisites (§8.21). ESLint's lint target is `src test` in `rests` and `src` in `keycloak-api` (generated code is ignored, §8.17); `keycloak-api/.gitignore` (`src/api/`) keeps the generated client out of the repo, and because Prettier's CLI reads `.gitignore` by default its format scripts in that package override the ignore list with `--ignore-path ../.prettierignore` (§8.20); `.gitignore` covers `keycloak-api/dist/` (via the `dist/` pattern) and `.openapi-generator/`.

### 8.20 `pnpm run gen:api` formatted nothing (fixed 2026-12-09, verified)
Prettier's CLI takes its ignore list from `[.gitignore, .prettierignore]` by default, and `backend/keycloak-api/.gitignore` lists `src/api/`. Every `prettier` call inside `keycloak-api` therefore skipped the generated files: `prettier --write "src/api/**/*.ts"` printed no file names and exited 0, and `prettier --check` reported `All matched files use Prettier code style!` **vacuously** — the generated client stayed in the generator's 4-space style and the `format`/`format:check` scripts in that package were no-ops.
**Fix:** `backend/keycloak-api/package.json` adds `"format:api": "prettier --write --ignore-path ../.prettierignore \"src/api/**/*.ts\""`, chained at the end of `gen:api`; the package's `format` and `format:check` scripts (added 2026-12-11, §11) quote their globs and take the same `--ignore-path` (they resolve to `backend/.prettierrc.mjs` by the upward config search). Verified on a full `pnpm run gen:api` (143 `.ts` files): Prettier rewrites all 143 to the 2-space/80-column style, a second pass reports every file `unchanged`, `pnpm run format:check` exits 0, and a strict `tsc` pass over the formatted sources reports the **same 69 type errors** as over the raw generator output (the §8.16 quirks: the `Set`/array schema mismatches and the missing inline-request model in `RealmsAdminApi.ts`), so formatting is layout-only. `keycloak-api/tsconfig.json` still declares `noUnusedLocals`/`noUnusedParameters`, which generated code violates (§8.16) — the package's build tolerates them and `rests/` compiles only its own `src`.

### 8.21 `docker compose up --build` failed — toolchain pins and Docker build inputs (fixed 2026-12-11, verified)
Three independent causes, each reproduced by running `docker compose build backend`:

1. **`engines.pnpm` contradicted the pinned pnpm.** `backend/package.json` carried `packageManager: pnpm@12.26.0`, `engines.pnpm: 12.28.0` and `engineStrict: true`; corepack fetches the `packageManager` version, so pnpm's engine check aborted in **both** Docker stages (`ERR_PNPM_UNSUPPORTED_ENGINE`: wanted `{"node":"~24.18.0","pnpm":"12.28.0"}`, current `{"node":"24.23.0","pnpm":"12.26.0"}`). The host install fails the same way. **Fix:** `engines.pnpm` → `12.26.0`, matching `packageManager` and the lockfile's `packageManagerDependencies` record. Verified: `pnpm install --frozen-lockfile` is green on the host (node 24.18.0, pnpm 12.26.0) and in both image stages.
2. **`engines.node: "~24.18.0"` vs the rolling base image.** `node:24-alpine` resolves to 24.23.0 → the same engine error. **Fix:** `backend/rests/Dockerfile` pins `FROM node:24.18-alpine` in both stages. Verified: the tag exists, pulls, and the image builds.
3. **The OpenAPI client the backend runs on was not in the build.** `routes.ts` imports `keycloak-admin2.ts`, which imports `@myapp/keycloak-api`; its `src/api/` is gitignored (§8.16) and generated from `openapi/openapi.json` at the **repository root** — outside the `./backend` context, and the Dockerfile copied only the workspace root files plus `rests/`. `tsc -p tsconfig.prod.json` failed with `src/keycloak-admin2.ts(9,8): error TS2307: Cannot find module '@myapp/keycloak-api'`. **Fix:** the `backend` service builds with `context: .` and `dockerfile: backend/rests/Dockerfile` (supersedes §8.19's pointer); the Dockerfile copies `backend/keycloak-api/` and `openapi/openapi.json`, installs `openjdk17-jre-headless` in the build stage (the generator jar 7.28.0 is vendored at `backend/keycloak-api/generators/7.28.0.jar`, so generation runs offline), runs `pnpm --filter @myapp/keycloak-api run gen:api` (then `format:api`, §8.20) **and** `run build` (`dist/js` + `dist/types`) before `pnpm --filter @myapp/backend-rests run build`, and the runtime stage copies both `dist/` trees. A root `.dockerignore` keeps `node_modules`, `dist/`, `.angular/`, `.turbo/` and `keycloak-api/src/api/` out of the context. Verified: the build generates 143 `.ts` files, compiles api + rests, and `docker compose up -d --build` brings up db (healthy) → keycloak (healthy, §8.11) → provision (exits 0, grants `view-users`) → backend → frontend; `docker compose build --no-cache frontend` builds the nginx image from scratch (bundle 258.66 kB raw / 72.08 kB initial transfer).
**What the live deployment shows on the current runtime path** (`routes.ts` → `keycloak-admin2.ts`): `GET /api/user-info` lists **all** realm groups because `routes.ts:34-50` sends `listGroups()` unfiltered (§13 item 3), and `GET /api/users/:id` reports `roles: []` / `attributes: {}` — `keycloak-admin2.ts` reads only the single-user representation and the realm groups (the §8.13 items 8/10 stay open); the hand-written `keycloak-admin.ts` (role-mappings + groups + attributes endpoints) is the variant that fills them, and `routes.ts` carries the FIXME blocks for switching back. `/api/health`, `/api/user-info` for alice, the 401/403/404 contract, the nginx `/api` proxy (200 through port 4200) and `docker compose exec keycloak bash /opt/keycloak/healthcheck.sh` (exit 0) are verified.
**Docs sync:** `rests/tsconfig.test.json` was deleted (commit `668d24d`), so `rests/package.json`'s format globs list `tsconfig.prod.json` in its place (verified: `pnpm run format:check` exits 0); the strict type-check of `src` + `test` is `pnpm exec tsc -p tsconfig.json --noEmit` (§14), and the workspace root's `build` script is `turbo run build` with `backend/turbo.json` wiring `build` on `lint`, `test` and `gen:api`.

---

## 9. Security notes (read before deploying anything real)

Everything here is demo-grade and deliberately readable:
- Realm import contains **plaintext user passwords** (`Alice123!`, `Bob12345!`), client secrets (`myapp-backend-service-account-secret`, `myapp-cli-secret`), the Keycloak bootstrap admin (`admin`/`admin`) and the Postgres password (`keycloak`). These live in `infra/myapp-realm.json` and `docker-compose.yml` and are checked into any future repo.
- `KC_HTTP_ENABLED: "true"` — Keycloak runs plain HTTP, no TLS, no `KC_HOSTNAME` TLS setup.
- `accessTokenLifespan: 300` (5 min) is reasonable; `ssoSessionMaxLifespan: 36000` (10 h).
- CORS is restricted to a single origin (`http://localhost:4200`); add origins via `ALLOWED_ORIGINS` (comma-separated), never wildcard.
- Privilege model: `infra/provision-keycloak.sh` grants the backend's service account `realm-management` → **`view-users`** (read-only), which is the grant that makes the Admin API work (§5). The realm role `admin` grants **nothing** to the Admin API (plain, non-composite) and must never be treated as a privilege. Never grant `realm-management` roles to end users. Alice's realm `admin` role is what `requireRealmRole('admin')` checks in the JWT; it is a *label* for the API, not a Keycloak privilege, and it does not let alice touch the Admin API. Escalate to `manage-users` only if the backend starts writing to Keycloak.
- ROPC (`myapp-cli`, password grant) exists only for curl demos. Do not let it become a login path: it bypasses PKCE and exposes passwords to the client secret.
- Production checklist: TLS + published `KC_HOSTNAME`, secrets from an environment/vault (not the realm JSON), no realm-imported credentials, rotate client secrets, delete `myapp-cli`, audit who holds `admin`.

---

## 10. Coding conventions actually used (follow them)

- **TypeScript strict everywhere.** Backend: `strict`, `noUnusedLocals`, `noUnusedParameters` (`tsconfig.json`). Frontend: `strict`, `strictTemplates`, `noPropertyAccessFromIndexSignature`, `isolatedModules` (`tsconfig.json` + `angularCompilerOptions`).
- **All runtime values in the backend come from env** with defaults that match docker-compose (`config.ts`). Do not hardcode URLs in backend code; frontend config is hardcoded by design (it is a browser constant).
- **Every function and interface has a doc comment** — JSDoc-style, one or two lines, stating *why* the code exists (the comments in `avante.md` asking for JSDoc on complex functions is honored throughout).
- **Errors are always thrown as `ApiError` factories** (`errors.ts`), never as bare `Error`. The response body shape `{ code, message }` is fixed.
- **Naming:** middleware `requireX`, verification `verifyX`, fetch `fetchX`, list `listX`, shaping `buildX`/`toX`.
- **Keycloak Admin REST calls are hand-written:** each Admin endpoint is one exported function in `backend/rests/src/keycloak-api.ts` (`getUser`, `getRealmRoleMappings`, `getUserGroups`, `getUserAttributes`, `getGroups`, `fetchClientRoleMappings`) built on `adminGet`; the path, the query parameters and the response interface (`KeycloakUser`/`KeycloakGroup`/`KeycloakRole`) are declared in the source. The OpenAPI registry and generated types were removed on 2026-12-07 (§8.16), so to add an Admin call, add a function that names the Keycloak endpoint and declares the response type. OIDC endpoints (token, discovery, JWKS) are not Admin REST resources and stay plain `fetch`.
- **Angular:** standalone components, templates in sibling `.html` files (`templateUrl`), signals (`signal`, `computed`), `inject()` instead of constructor DI, functional guards (`canMatch`), lazy `loadComponent` for the user-info page, zoneless change detection, signal forms (`@angular/forms/signals`). Templates use the new `@if/@else/@for` syntax. No `NgModule`, no lifecycle hooks, no reactive forms (`ReactiveFormsModule`/`FormBuilder` are not used).
- **CSS:** plain global stylesheet in `src/styles.css`, semantic class names (`.login-card`, `.profile-card`, `.badge role/group/verified/unverified`). Accessibility: `role="alert"` on error blocks, labelled inputs.
- **Linting:** ESLint 10 flat config in **both** packages. `frontend/eslint.config.ts` is a TypeScript flat config — it was migrated from the `eslint.config.js` that `ng add @angular-eslint/schematics` generated (2026-11-27; the JS file is deleted, ESLint 10 picks `eslint.config.ts` on its own), with angular-eslint 22.8.0 and `@angular-eslint/builder` wired into `angular.json` as the `lint` target, and uses `@eslint/js` recommended, `typescript-eslint` recommended + stylistic, `angular.configs.tsRecommended` (component/directive selectors must be prefixed `app`), `angular.configs.templateRecommended` and `templateAccessibility` on component templates. `backend/rests/eslint.config.ts` (migrated from `eslint.config.mjs` on 2026-11-27, the same `defineConfig` pattern as the frontend; it moved into `rests/` on 2026-12-07, because ESLint 10 resolves `files` patterns relative to the config file and the lint script runs in `rests/`) uses `@eslint/js` recommended, `typescript-eslint` recommended + stylistic, and ignores `dist/**`, `node_modules/**` and its own config file (§8.17). Both add `eslint-config-prettier` (turns off every rule that conflicts with Prettier) and `eslint-plugin-prettier` with `'prettier/prettier': 'error'`, so formatting is enforced by the linter and `pnpm run lint:fix` reformats the file. Verified: the rule reports formatting errors (`"hello"` → `'hello'`) and `--fix` corrects them; accessibility rules report template issues (`<img>` without `alt`). Gotchas: (1) ESLint 10 rejects **nested `extends`**, so `eslint-plugin-prettier`'s `configs.recommended` preset cannot go in `extends` — register `plugins: { prettier: prettierPlugin }` and set the rule explicitly; (2) in the backend the base `no-unused-vars` does not understand TypeScript parameter properties and flags `ApiError`'s `public readonly status` / `public readonly code`, so it is set to `off` and `@typescript-eslint/no-unused-vars` with `argsIgnorePattern: '^_'` is used (`_next` in `errorHandler` stays legal); (3) `frontend/src/index.html` is plain HTML, not an Angular template — the template parser fails on it, so the `lint` builder's `lintFilePatterns` are `src/**/*.ts` and `src/app/**/*.html`; (4) `eslint.config.ts` in **both** packages is loaded by ESLint 10 through **`jiti`** (ESLint declares it as an *optional peer dependency* and rejects anything below 2.2). pnpm 12 resolves that peer and places jiti inside ESLint's own dependency directory (`node_modules/.pnpm/eslint@10.15.0_jiti@2.7.0…/node_modules/jiti`), so ESLint's config-loader finds it without any hoisting. `jiti` 2.7.0 is pinned explicitly in both `package.json` files (added 2026-11-27) and committed in both lockfiles, so `pnpm install --frozen-lockfile` in the Dockerfiles installs it as well. Without it lint aborts with `The 'jiti' library is required for loading TypeScript configuration files.` Both configs self-ignore their own file. Verified: each TS config produces lint output identical to the JS file it replaced, and both type-check — frontend (TS 6.0.3, needs `--ignoreConfig`) `pnpm exec tsc --noEmit --ignoreConfig --strict --skipLibCheck --target ES2022 --module ES2022 --moduleResolution bundler --esModuleInterop eslint.config.ts`; backend (TS 6.0.3, needs `--ignoreConfig` **and** `--ignoreDeprecations 6.0` because `moduleResolution: "node"` is deprecated in TS 6) `pnpm exec tsc --noEmit --ignoreConfig --strict --noUnusedLocals --noUnusedParameters --target ES2022 --module commonjs --moduleResolution node --ignoreDeprecations 6.0 --esModuleInterop --skipLibCheck eslint.config.ts`.
- **Formatting:** Prettier **3.10.2** in the backend workspace and **3.10.1** in the frontend (`backend/.prettierrc.mjs` — an ESM config, found by the upward config search from `keycloak-api/` too — and `frontend/.prettierrc` — JSON — express the same options: `singleQuote: true`, `tabWidth: 2`, `semi: true`, `printWidth: 80`, `trailingComma: "all"`, `endOfLine: "lf"` — the first three match the style the repo already had; 80 columns wraps the long lines that were previously written on one line). `backend/.prettierignore` excludes `node_modules/`, `dist/`, `pnpm-lock.yaml`, `Dockerfile` and `.env.example`; `frontend/.prettierignore` excludes `node_modules/`, `dist/`, `.angular/`, `pnpm-lock.yaml`, `nginx.conf` and `Dockerfile`. The vendored `openapi/openapi.json` is outside the format globs, so it is never reformatted (§8.17). Run `pnpm run format` after edits; `pnpm run format:check` is the gate. Gotchas: (1) `frontend/.prettierrc` must be plain JSON — Prettier 3.10 parses comments in it as config keys and prints "Ignored unknown option" warnings; (2) Prettier's method-chain breaking is **non-idempotent** in `backend/rests/src/auth.ts` and `backend/rests/src/server.ts` (a single `--write` pass leaves `res\n.status(...)\n.json({...})` chains that `--check` then flags) — run `pnpm run format` a second time, verified to stabilize both files; (3) Prettier's CLI takes its ignore list from `[.gitignore, .prettierignore]` by default, so inside `backend/keycloak-api` the generated `src/api/` is excluded by that package's own `.gitignore` — every format script there passes `--ignore-path ../.prettierignore` so Prettier sees the generated files (§8.20).
- **Tests:** backend `test/*.spec.ts` runs **Vitest 5.1.2** (`rests/vitest.config.mts`: node environment, `include: ['test/**/*.spec.ts']`, `globals: false` — every suite imports `describe/it/expect/vi` from `vitest` and mocks with `vi.fn()`; §8.18) — 25 tests in 4 suites. Vitest bundles the suites with esbuild, so the loosened `tsconfig.test.json` (relaxed `noUnused*`) is no longer a transform config and has been deleted (§8.21): strict type-checking of `src` + `test` is `pnpm exec tsc -p tsconfig.json --noEmit`. frontend `src/app/**/*.spec.ts` runs via `ng test` with Vitest. Tests use fakes (fake Express response in `auth.spec.ts`, local RSA key pair in `jwt.spec.ts`, stubbed `global.fetch` in `keycloak-api.spec.ts` that records every Admin REST URL the client builds, stubbed Keycloak service in `user-info.service.spec.ts`) — no live Keycloak in tests, deliberately.

---

## 11. Commands

**Backend** (workspace root `backend/`, packages `backend/rests/` and `backend/keycloak-api/`):
```bash
pnpm install         # corepack runs the pinned pnpm 12.26.0 (§8.21); layout settings come from pnpm-workspace.yaml
pnpm -r run build    # turbo run build: gen:api + lint + test prerequisites, then tsc in both packages (§8.21)
pnpm -r test         # vitest in rests (25 tests, 4 suites, ~0.2 s); keycloak-api has no test script
pnpm -r run lint     # eslint src test in rests, eslint src in keycloak-api (src/api/** ignored, §8.17) → green
pnpm -r run format   # prettier --write in both packages (§10)
pnpm -r run format:check # prettier --check, exits 0 when every file is already formatted
```
**Inside `backend/rests/`** (the workspace root has no lifecycle scripts, so run these in the package, §8.18):
```bash
pnpm run build       # tsc -p tsconfig.prod.json → dist/  (always run before pnpm start, §8.1)
pnpm run dev         # tsx watch src/server.ts (no dist needed)
pnpm exec tsc -p tsconfig.json --noEmit   # strict type-check of src + test (tsconfig.test.json is deleted, §8.21)
pnpm test           # vitest run (25 tests, 4 suites, ~0.2 s, §8.18)
pnpm run lint       # eslint src test → green (0 problems)
pnpm run lint:fix   # eslint src test --fix
pnpm start          # prestart rebuilds dist, then node dist/server.js (§8.1)
pnpm run format      # prettier --write: src/**/*.ts, test/**/*.ts, eslint.config.ts, vitest.config.mts, package.json, tsconfig.json, tsconfig.prod.json
pnpm run format:check # prettier --check, exits 0 when every file is already formatted
```
**Inside `backend/keycloak-api/`** (the OpenAPI tooling `rests/` runs on, §8.16):
```bash
pnpm run gen:api     # clean:api → openapi-generator-cli (jar 7.28.0, needs Java; inputSpec ../../openapi/openapi.json) → src/api (143 .ts), then format:api (§8.20)
pnpm run build       # tsc -p tsconfig.json → dist/js (CommonJS) + dist/types (declarations)
pnpm run format      # prettier --write over src/**/*.ts (the generated code included, §8.20) + the package's config files
pnpm run format:check # prettier --check, exits 0 when every file is already formatted
```

**Frontend** (in `frontend/`):
```bash
pnpm install         # green; pins fixed (§8.2) — Angular 22.3.0, TypeScript 6.0.3, vitest 5.1.2, prettier 3.10.1
pnpm start          # ng serve, proxies /api → http://localhost:3000 via proxy.conf.json
pnpm run build       # green (initial bundle ~331 kB raw / 90 kB transfer; output dist/myapp-frontend)
pnpm run watch       # incremental dev build
pnpm test           # ng test → vitest: green, 7 tests (login.component.spec.ts + user-info.service.spec.ts)
pnpm run lint       # ng lint (angular-eslint on src/**/*.ts and src/app/**/*.html, prettier/prettier) → green
pnpm run lint:fix   # ng lint --fix
pnpm run format      # prettier --write: src/**/*.{ts,html,css} + angular.json, eslint.config.ts, package.json, proxy.conf.json, tsconfig*.json
pnpm run format:check # prettier --check, exits 0 when every file is already formatted
```

**Full stack** (in the project root):
```bash
docker compose config          # validates the file (currently OK)
docker compose up -d --build   # db → keycloak → provision → backend → frontend (§8.21)
docker compose logs -f keycloak provision
docker compose exec keycloak /opt/keycloak/bin/kcadm.sh config credentials --server http://localhost:8080 --realm master --user admin --password admin
```
Keycloak starts in about 12s. Only `backend` and `frontend` are built locally; `db`, `keycloak` and `provision` come straight from registry images. The backend builds from the **repository root** with `dockerfile: backend/rests/Dockerfile` (§8.21): the build stage installs `openjdk17-jre-headless` and runs `pnpm --filter @myapp/keycloak-api run gen:api` + `build`, so the OpenAPI client `@myapp/keycloak-api` is generated inside the image (its `src/api` is gitignored, §8.16). **I ran the full stack on 2026-12-11** (`docker compose up -d --build`): Postgres healthy, Keycloak imported the realm (with the 12 scope warnings of §5) and reports **healthy** (the healthcheck fix in §8.11), `provision` exits 0 and grants the service account `view-users` (§5), the backend serves `/api/health`, `/api/user-info` and the 401/403/404 contract, and nginx serves `/login` and proxies `/api/` to the backend (§8.21). `docker compose build --no-cache frontend` builds the nginx image from scratch. Take the stack down with `docker compose down` (the `keycloak-db` volume keeps the imported realm; `docker compose down -v` resets it).

**Smoke test with curl (uses `myapp-cli`, password grant) — verified outputs:**
```bash
TOKEN=$(curl -s -X POST http://localhost:8080/realms/myapp/protocol/openid-connect/token \
  -d grant_type=password -d client_id=myapp-cli -d client_secret=myapp-cli-secret \
  -d username=alice -d password='Alice123!' | jq -r .access_token)
curl -s http://localhost:3000/api/health                          # {"status":"UP","keycloak":"http://localhost:8080","realm":"myapp"}
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/user-info   # 200 {"sub":"alice","username":"alice","fullName":"Alice Anderson","email":"alice@xx.com","roles":["admin","user"],"groups":[],"locale":"en","audience":["myapp-backend"],…}
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/users/bob   # 200 {"username":"bob","roles":["user"],"attributes":{"department":["Operations"],"locale":["en"],"preferredLanguage":["en"]},"groups":[],"createdAt":null,"lastLogin":null}
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/users/ghost # 404 {"code":"not_found","message":"User \"ghost\" not found in realm \"myapp\""}
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/nope         # 404 not_found
curl -s http://localhost:3000/api/user-info                       # 401 {"code":"unauthorized","message":"Missing Authorization: Bearer <JWT>"}
# bob's token against /api/users/:id → 403 {"code":"forbidden","message":"Realm role \"admin\" is required"}
```
Decoding the token to confirm the claims (§5):
```bash
node -e "const p=process.argv[1].split('.')[1];console.log(JSON.parse(Buffer.from(p,'base64url').toString('utf8')))" "$TOKEN"
```
`aud` is `"myapp-backend"`, `realmRoles` is `["admin","user"]` and `sub` is `"alice"` — all three required by the backend. The live realm's demo users differ from `infra/myapp-realm.json` (alice's email is `alice@xx.com` and unverified); see the reset note in §8.12 and `readme.md`.

---

## 12. Legacy artifacts and superseded instructions

`avante.md` (30 lines) is a project-instruction prompt written for the **Avante.nvim** AI assistant plugin, with `av2.lua` as its companion Neovim keymap config (Alt+p/Alt+n for history navigation in the `AvanteInput` filetype) and `av.lua` as an empty placeholder. They are developer-tooling files, not application code. **Keep them** — deleting them breaks the author's editor setup.

`avante.md` was written before this project existed and no longer describes it. Its claims conflict with the verified reality, and per the handover rules the conflicting parts are replaced here:

| `avante.md` claim | Reality (this document) |
|---|---|
| "scalable e-commerce platform targeting big government businesses" | Keycloak auth demo with two pages and three REST endpoints (§1) |
| "backend: nodejs, postgres" | backend is Node/Express 5; PostgreSQL is **Keycloak's** datastore only, the application has no database (§4) |
| "java, JavaEE" expertise | no Java code, no JavaEE stack anywhere in the repo |
| "testing: jest" | Vitest for the backend **and** Vitest for the frontend (§10) |
| "angular … hooks patterns" | Angular 22 with signals, zoneless change detection, standalone components, functional guards — no lifecycle hooks (§10) |
| "following angular best practices" | honored, but the frontend's dependency pins are incompatible with Angular 22 (§8.2) |
| "deployment: docker" | correct and implemented: `docker-compose.yml` + two Dockerfiles (§3) |
| "self-documenting code, clear names, JSDoc" | correct, continue (§10) |
| "follow the existing folder structure" | correct, see §2 |

AGENTS.md takes precedence over `avante.md`. If an AI agent is configured to read `avante.md`, point it at AGENTS.md instead (the project prompt file Avante reads is the one to update when the project changes).

**Toolchain leftovers at the repository root** (verified 2026-12-11): `package.json` (`@myapp/workspace`) is the pre-migration root that survived the 2026-12-07 restructuring — its `devDependencies` still name `jest`, `ts-jest`, `typescript ^5.7.2` and its `engines.node` is `~26.14.0` (the host runs node 24.18.0, so `pnpm install` there prints an engine warning). It is **not** a workspace root: there is no `pnpm-workspace.yaml` at the repository root, and neither half of the project installs from it (§11). A root `pnpm-lock.yaml` appears if someone runs `pnpm install` there — it records only corepack's `packageManagerDependencies` (pnpm 12.26.0), installs nothing, and is not part of the toolchain; keep it out of the repo.

---

## 13. What I expected to do and did not (open work)

**Done during the 2026-11/12 handover:** #1 healthcheck (§8.11), #2 the provision grant (§5, now `view-users`), #3 token mappers/scopes (§8.12), #4 frontend pins (§8.2), #5 `prestart` (§8.1), #6 git (§1), #7 login UX (§8.3), #8 `toUserProfile` (§8.13), #16 `keycloak.init()` (§8.15), the OpenAPI refactor of every Admin REST call (§6, §8.16), the Jest → Vitest migration of the backend suite (§8.18), the compose Dockerfile pointer (§8.19), the Prettier pass chained at the end of `gen:api` (§8.20), and the Docker deployment fix (§8.21: pnpm/node engine pins, repo-root build context, the OpenAPI client generated inside the image).

Remaining, in rough priority order:

1. **Add an admin page** using `GET /api/users/:id`, with a frontend `UserProfile` type mirroring `toUserProfile` (§8.4) — the backend side is already fixed.
2. **Assign alice and bob to the realm groups** (§8.6: add `"attributes": { "defaultGroup": ["users"] }` to the realm object in `infra/myapp-realm.json`) so `groups` is non-empty.
3. **Decide on `groups`/`locale`** (§8.5) — group data is now real (the Admin API operation); if memberships should come from the token, request the optional scopes explicitly in `keycloak.login({ scope: 'microprofile-jwt organization' })`.
4. **Add a backend healthcheck** to docker-compose (§8.10). Note that `/api/health` reports UP even when the Admin API is unusable (§5) — make the probe check the Admin API, not just token issuance.
5. **Add integration tests**: the Vitest suite covers JWT verification, role middleware, profile shaping and the hand-written Admin REST transport (`keycloak-api.spec.ts`), but nothing exercises `routes.ts` end-to-end, the error handler, or CORS. A `supertest` suite against `createApp()` with a stubbed Keycloak is the natural next step.
6. **Correct the misleading comments** (§8.7) — `jwt.ts` and `login.component.spec.ts` treat `myapp-backend-audience` as a realm role.
7. **Production hardening** (§9) — TLS, secrets out of the realm JSON, scoped admin privileges, remove `myapp-cli`.
8. **Replace `atob` JWT decoding** (§8.9).
9. **Client role mappings** (§8.13) — unreachable with `view-users`; needs `manage-users` plus a client-UUID lookup.
10. **`createdAt`/`lastLogin`** (§8.13) — the single-user representation has no created timestamp and the Admin API has no endpoint for it; `lastAccess` lives on the sessions resource.
11. **Real application data**: if MyApp is to become the e-commerce platform described in `avante.md`, this stack provides identity only. A Postgres schema, an ORM, and a second database service in docker-compose are entirely missing.

---

## 14. Verification checklist after any change

Status legend: **green** = I ran it and it passed; **BLOCKED** = I ran it and it fails today. Most of these were executed during this handover against a live stack; `jq`, `curl` and `psql` are installed on this machine, so the smoke test runs from the host.

```bash
cd backend && pnpm install && pnpm -r run build && pnpm -r test   # green (25 tests, 4 suites, Vitest §8.18; turbo runs lint/test/gen:api before build, §8.21)
cd backend/rests && pnpm exec tsc -p tsconfig.json --noEmit      # green (strict type-check of src + test, §8.18)
cd backend/keycloak-api && pnpm run gen:api                      # green, regenerates src/api (143 .ts files) and formats them with Prettier (§8.20)
cd backend/keycloak-api && pnpm run build                        # green (dist/js + dist/types, §8.16)
cd backend/keycloak-api && pnpm run lint                         # green (src/api/** is ignored, §8.17)
cd backend/keycloak-api && pnpm run format:check                 # green (exit 0, generated code formatted to backend/.prettierrc.mjs, §8.20)
cd backend/rests && pnpm run lint                                # green (0 problems, §8.17)
cd backend/rests && pnpm run format && pnpm run format:check     # green only after running format twice (§10 gotcha 2)
cd backend/rests && pnpm run build && pnpm exec tsc -p tsconfig.prod.json --outDir /tmp/opencode-check && diff -r dist /tmp/opencode-check   # §8.1 staleness check, must be identical (§8.21: prod build compiles src only)
cd frontend && pnpm install                                 # green (pins fixed, §8.2)
cd frontend && pnpm run build                               # green
cd frontend && pnpm test                                    # green (7 tests: 6 login + 1 user-info)
cd frontend && pnpm run lint                                # green ("All files pass linting")
cd frontend && pnpm run format:check                        # green (exit 0, all files formatted)
docker build -f backend/rests/Dockerfile -t myapp-backend .      # green from the repo root (§8.21: generates src/api, compiles api + rests; container serves /api/health against a live Keycloak)
docker compose build backend                                        # green (context: . + dockerfile: backend/rests/Dockerfile, §8.21)
docker compose build --no-cache frontend                          # green (bundle 258.66 kB raw / 72.08 kB initial transfer, §8.21)
docker compose config                                   # green
docker compose up -d --build                            # green, the full stack (§8.21)
docker compose up -d db keycloak                            # keycloak imports the realm and reports healthy (§8.11 fixed)
docker compose exec keycloak bash /opt/keycloak/healthcheck.sh   # exit 0 (the fixed probe, §8.11)
docker compose exec keycloak /opt/keycloak/bin/kcadm.sh config credentials --server http://localhost:8080 --realm master --user admin --password admin   # green
docker compose exec keycloak /opt/keycloak/bin/kcadm.sh get-roles -r myapp --uusername service-account-myapp-backend --cclientid realm-management   # green, shows `view-users` after the provision grant (§5); empty on a fresh import
docker compose exec keycloak /opt/keycloak/bin/kcadm.sh get client-scopes -r myapp   # 11 scopes (§5)
node -e "...decode the JWT payload…"                    # claims of a live token (§11)
curl /api/health, /api/user-info as alice, /api/users/bob as alice, /api/users/ghost, /api/nope, /api/user-info without a token   # verified outputs in §11
```
After editing `infra/myapp-realm.json`: restart Keycloak (`docker compose restart keycloak`) so `--import-realm` re-applies, then re-run the curl smoke test, then re-check the `realmRoles`, `aud` and `sub` claims. To reset the realm to the JSON exactly, use `docker compose down -v` (§8.12). If you change docker-compose, run `docker compose config` before `up`. After regenerating the OpenAPI types (`pnpm run gen:api`), re-run `pnpm test`, `pnpm run lint` and `pnpm run format:check`.
