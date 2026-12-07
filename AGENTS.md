# AGENTS.md — handover document for `keyclock-demo` ("MyApp")

Author: outgoing senior engineer. Last verified: 2026-11-26.
Everything below was checked by running the build, the tests, the config validators and a live Keycloak 26.0.8 — not copied from comments. §8 states which claims were executed and which are code-reading findings.

Read this file before touching anything. It replaces `avante.md` (see §12).

---

## 1. TL;DR — what this project actually is

A **Keycloak 26 identity/authentication demo**, not an e-commerce platform.
It is a three-part stack that demonstrates one thing end-to-end: **how an Angular SPA logs in via Keycloak, and how a Node/Express REST API verifies the resulting JWT and reads the user's profile from the Keycloak Admin REST API**.

- No application database, no orders, no catalog, no Java/JavaEE code. PostgreSQL exists only as Keycloak's own datastore.
- Two pages: `/login` and `/user-info`. Three REST endpoints: `/api/health`, `/api/user-info`, `/api/users/:id`.
- Demo quality: it works for a happy path with two hardcoded users. It is **not** production-ready (see §9).
- Git was initialized during this handover (2026-11-26): branch `main`, one commit (`18a62ea`), tag `backend-working`. There is **no history before that commit** — do not assume any.

Current state of the code (verified):

| Area | Status |
|---|---|
| Package manager | **pnpm 12.23.0** (migrated from npm on 2026-11-26, pinned via `packageManager` in both `package.json` files, run through corepack). Backend install/build/tests green; frontend install green; the backend Docker image builds and serves `/api/health` |
| Backend TypeScript | compiles clean (`pnpm run build` → no errors), 8 Jest tests pass |
| Backend `dist/` | rebuilt during this handover (2026-11-26), now matches `src`; it was stale before and broken against Keycloak 26 (see §8.1) |
| Frontend | **cannot build** — `pnpm install` succeeds, `pnpm run build` fails on the TypeScript version pin; see §8.2 |
| docker-compose.yml | valid (`docker compose config` exits 0), Keycloak/Postgres/provision/backend services are consistent |
| Frontend Dockerfile | its `RUN pnpm run build` fails for the same TypeScript reason (§8.2 reproduced locally; the image build itself was not run) |
| Keycloak container | starts fine (26.0.8, realm imported) but reports **unhealthy forever** — the healthcheck script compares a CRLF line (§8.11), so `provision` never runs |
| `GET /api/user-info` | **broken out of the box** — the service account lacks Admin API permissions (§5, §8.11) and the token has no `sub` claim (§8.12) |
| `GET /api/users/:id`, `/api/health`, 401/403/404 paths | **verified working** once the service account is granted `realm-management` → `manage-users` |

---

## 2. Repository map

```
keyclock-demo/
├── docker-compose.yml           # full stack: db, keycloak, provision, backend, frontend
├── AGENTS.md                    # this file (handover)
├── avante.md                    # legacy AI-plugin prompt, superseded (§12)
├── infra/
│   ├── myapp-realm.json         # Keycloak realm "myapp" (228 lines) — imported on Keycloak start
│   └── keycloak-healthcheck.sh  # health probe for the Keycloak container (management port 9000)
├── backend/
│   ├── src/        server.ts config.ts routes.ts auth.ts jwt.ts keycloak-admin.ts errors.ts
│   ├── test/       auth.spec.ts jwt.spec.ts keycloak-admin.spec.ts   (Jest)
│   ├── dist/       compiled output (gitignored; rebuilt 2026-11-26 — see §8.1)
│   ├── openapi/    keycloak-admin-api.json (vendored Keycloak 26.0.8 OpenAPI spec) + README.md
│   ├── openapitools.json  # OpenAPI Generator config (generator key "keycloak-admin-api")
│   ├── keycloak-api/  generated OpenAPI client, a workspace package (pnpm run gen:api)
│   │   ├── index.ts   hand-written barrel (the generated barrel is ignored — §8.16)
│   │   ├── apis/  models/  runtime.ts  (auto-generated, never hand-edited)
│   │   └── package.json  tsconfig.json  dist/ (gitignored, built by pnpm run build:api)
│   ├── package.json  pnpm-lock.yaml  pnpm-workspace.yaml  jest.config.js  eslint.config.ts  tsconfig.json  tsconfig.test.json  Dockerfile  .env.example  .gitignore  .prettierrc  .prettierignore
│   └── node_modules/  (pnpm, isolated layout with @types hoisted; gitignored)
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
- `backend/src/*.ts` → `backend/dist/*.js` one-to-one (CommonJS output, `tsc` only).
- `*.spec.ts` is the test file suffix in both halves of the project.
- All realm/client identifiers are prefixed `myapp-` (`myapp-frontend`, `myapp-backend`, `myapp-cli`).
- All Angular components are standalone (no NgModule, no `AppModule`).
- Package manager is **pnpm 12.23.0**, pinned in the `packageManager` field of each `package.json` (corepack runs it). pnpm 12 reads its layout/build settings from each project's `pnpm-workspace.yaml`, not from `.npmrc`, so keep those files in sync with the toolchain.
- `backend/keycloak-api/` is machine-generated (`pnpm run gen:api`, §8.16). Only its `index.ts` barrel is hand-written; `apis/`, `models/` and `runtime.ts` are never edited by hand — regenerate from `openapi/keycloak-admin-api.json` instead.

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
   └─ keycloak-admin.ts  uses its OWN service-account token (client_credentials) to call
        Keycloak Admin REST API (/admin/realms/myapp/users/{id}, /groups)
   ▼
JSON response  { …UserInfo }   (errors: { code, message } with 401/403/404/502/500)
```

Two tokens exist and they are not interchangeable:
1. the **user's** access token (audience `myapp-backend`) — proves who the caller is;
2. the **backend's service-account** token — proves the backend is allowed to read Keycloak's Admin API.

The backend never trusts claims from the SPA directly: it re-verifies the JWT cryptographically and fetches the profile from Keycloak (`keycloak-admin.ts:79`).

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
- `aud: ["myapp-backend"]` — via the `oidc-audience-mapper` — required by `jwt.ts:61-64`, otherwise `verifyAccessToken` throws 403;
- `realmRoles: [...]` as a **flat** claim — via `oidc-usermodel-realm-role-mapper` with `claim.name: "realmRoles"` — required by `auth.ts:31`, otherwise every role check fails.

If you create a new realm, a new client, a new scope, or remove this scope from the defaults, the backend stops authenticating. Always re-import the realm after edits.

**The import drops every built-in client scope.** Verified in the Keycloak startup log: twelve warnings of the form `Referenced client scope 'profile' doesn't exist` (profile, email, roles, web-origins, acr, basic, offline_access, microprofile-jwt, phone, address, organization) — they are referenced in `defaultDefaultClientScopes`/`defaultOptionalClientScopes` (lines 213–228) but do not exist at import time, so they are discarded. After import the realm has exactly two scopes: `offline_access` and `myapp-backend-audience`.
Consequences of a live token (decoded payload of alice's access token): `scope: "myapp-backend-audience"`, and **no `sub`, no `preferred_username`, no `email`, no `name` claims**; `/realms/myapp/protocol/openid-connect/userinfo` returns an empty body. See §8.12 for the endpoints this breaks.

**The provisioning service in docker-compose.yml (lines 50–55)** is not optional — **and the role it assigns is the wrong one.** Verified on a live Keycloak 26.0.8:

Keycloak creates the service-account user (`service-account-myapp-backend`) when the client is imported, and realm-import JSON cannot express its role mappings, so a provisioning step is required. The compose line grants the **realm role `admin`**, which is declared in the realm JSON as a plain, non-composite role — it grants **nothing** to the Admin REST API. With only that role, `/admin/realms/myapp/users` and `/admin/realms/myapp/groups` return **HTTP 403** for the service-account token, and `/api/user-info` / `/api/users/:id` fail with `502 keycloak_upstream_error`. Alice's own token (holding realm `admin`) is also rejected by the Admin API — the realm's `admin` role is not Keycloak's built-in composite `admin` role.

**The verified working grant** is a `realm-management` client role:
```bash
kcadm.sh add-roles -r myapp --uusername service-account-myapp-backend --cclientid realm-management --rolename manage-users
```
After this, the Admin API returns 200 and `/api/users/:id` returns a real profile. Use `view-users` instead of `manage-users` for a read-only backend (safer, see §9). Replace the compose `provision` entry point accordingly. The grant persists across `docker compose restart keycloak` (the realm re-import does not remove role mappings that are not in the JSON) — verified.

**Keycloak 26 specifics that changed the code:**
- no `/realms/{realm}/token` shorthand → `keycloak-admin.ts:61` uses `/protocol/openid-connect/token`;
- no built-in master-realm `admin` user → bootstrap via `KC_BOOTSTRAP_ADMIN_USERNAME` / `KC_BOOTSTRAP_ADMIN_PASSWORD`;
- health endpoints live on the management port (9000) and the image has no `curl` → `infra/keycloak-healthcheck.sh` uses bash's `/dev/tcp`.

---

## 6. Backend module map

| File | Responsibility | Key symbols |
|---|---|---|
| `backend/src/config.ts` | env-driven config with docker-compose defaults | `config` (port, keycloakUrl, realm, backendClientId, backendClientSecret, allowedOrigins) |
| `backend/src/errors.ts` | canonical API error type + factories | `ApiError` (status, code, message); `unauthorized`/`forbidden`/`notFound`/`upstreamError` |
| `backend/src/jwt.ts` | OpenID discovery (cached), remote JWKS (cached per URI), JWT verification, role helpers | `loadOpenIdConfig`, `warmUpOpenIdConfig`, `getJwks`, `verifyClaims`, `verifyAccessToken`, `extractRealmRoles`, `hasRealmRole` |
| `backend/src/auth.ts` | Express middleware; attaches verified claims to `req.authClaims` (module augmentation) | `requireAuth`, `requireRealmRole(role)` |
| `backend/src/keycloak-admin.ts` | service-account token (cached), Admin REST API calls through the generated `myapp-keycloak-api` client (`UsersApi`, `GroupsApi`, `Configuration`, `ResponseError`), response shaping | `getServiceAccountToken`, `fetchUserProfile`, `listGroups`, `isoTimestamp`, `buildUserInfo`, `toUserProfile` |
| `backend/src/routes.ts` | the three endpoints | `apiRouter` |
| `backend/src/server.ts` | logging, error handler, `createApp()` (exported for tests), `main()` | `createApp`, `errorHandler` |

Endpoint contract (all under `/api`):
- `GET /api/health` — unauthenticated. Returns `{ status:'UP', keycloak, realm }`. **It fetches the backend's service-account token first** (`routes.ts:15`), so it fails with 502 `keycloak_upstream_error` when Keycloak rejects the client-credentials request, and 500 when Keycloak is unreachable. Note that it returns UP even when the Admin API is unusable (§5) — token issuance and Admin API permission are separate things.
- `GET /api/user-info` — `requireAuth` + `requireRealmRole('user')`. Profile assembled from claims + Keycloak.
- `GET /api/users/:id` — `requireAuth` + `requireRealmRole('admin')`. Admin lookup of any realm user. Note that its `roles`, `attributes`, `createdAt` and `lastLogin` are structurally empty (§8.13).

Error contract (never change the shape): `{ "code": <string>, "message": <string> }` with
401 `unauthorized`, 403 `forbidden`, 404 `not_found`, 502 `keycloak_upstream_error`, 500 `internal_error`, 404 `not_found` for unmatched routes (`server.ts:27`).

Express 5 (`express ^5.1.0`) is used deliberately: it catches rejected promises from async middleware, so async middleware that throws `ApiError` is handled by `errorHandler` without extra wrapping.

---

## 7. Frontend module map

Angular **22**, standalone components, signals, **zoneless change detection** (`app.config.ts:14`), functional guards via `canMatch`, `provideHttpClient(withFetch())` (fetch-based interceptor style), app bootstrap via `provideAppInitializer` so Keycloak is initialized before the first navigation.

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
`frontend/src/app/pages/user-info/user-info.service.ts:8-26` and `backend/src/keycloak-admin.ts:31-49`.

---

## 8. Known blockers, bugs and gotchas
Items 8.1, 8.2, 8.11, 8.12, 8.13, 8.14 and 8.15 were reproduced by running the build, the toolchain (npm and pnpm), `ng test`, and a live Keycloak 26.0.8; 8.15 was reproduced in a browser against `ng serve`. Items 8.3–8.10 are findings from reading the code and the realm/config files; 8.6 is documented Keycloak behavior that this realm's JSON does not implement.

### 8.1 `backend/dist/` drifts from `src` — it was broken against Keycloak 26
`dist/keycloak-admin.js` was built at 10:28 while `src/keycloak-admin.ts` was last edited at 14:14. The compiled file still called the removed Keycloak shorthand `/realms/myapp/token`; the source uses `/realms/myapp/protocol/openid-connect/token`.
**Symptom:** `pnpm start` (`node dist/server.js`) fails with `502 keycloak_upstream_error`, and `/api/health` is useless.
**I rebuilt `dist/` during this handover, so it currently matches `src` (verified byte-identical to a fresh `tsc` run).** The drift will reappear as soon as anyone edits `src` without rebuilding.
**Rule:** `pnpm run build` before every `pnpm start`. `dist/` is gitignored; treat it as disposable, never as source. If you add a `prestart` script, this class of bug disappears.

### 8.2 The frontend toolchain is pinned to versions that cannot build
`frontend/package.json` declares `typescript: ~5.9.2` and `vitest: ^0.1.6`.
- Angular 22 (`@angular/build` / `@angular/compiler-cli`) peer-requires **TypeScript `>=6.0 <6.1`** — `pnpm run build` fails with: `The Angular Compiler requires TypeScript >=6.0.0 and <6.1.0 but 5.9.3 was found instead.`
- `@angular/build:unit-test` peer-requires **vitest `^4.0.8 || ^5.0.0`**. `vitest@0.1.6` does not exist in the npm registry (pnpm resolves it to `0.1.27`).
- The npm lockfile is gone after the pnpm migration (2026-11-26): `frontend/pnpm-lock.yaml` is committed and `pnpm install` completes cleanly — the peer conflicts are warnings, not `ERESOLVE` aborts.

**Fix:** set `"typescript": "~6.0.3"` and `"vitest": "^4.0.8"` in `frontend/package.json`, then `pnpm install` and commit the refreshed lockfile.
This also unblocks `frontend/Dockerfile`, whose `RUN pnpm run build` currently fails → the `frontend` image in docker-compose cannot be built.

### 8.3 The login form collects credentials that are never used
`login.component.ts` builds a signal form (`form()` with `required`/`email`/`minLength` rules) around the `credentials` model signal, and its submission action discards the values and calls `auth.login()`, which sends the browser to Keycloak's own login page. Users type a password into a form that does nothing, then have to type it again on Keycloak's page.
**Recommendation:** keep the Keycloak redirect, drop the local inputs (a single "Sign in" button), or forward the typed username to `keycloak.login({ username: ... })` as a pre-filled hint. Do not implement a password grant here — that is `myapp-cli`'s purpose and it is a deliberate anti-pattern.

### 8.4 `GET /api/users/:id` returns a different shape than its TypeScript type claims
The backend returns `toUserProfile()` (`keycloak-admin.ts:138-152`): `id`, `username`, `fullName`, `firstName`, `lastName`, `email`, `emailVerified`, `enabled`, `roles`, `attributes`, `createdAt`, `lastLogin`.
The frontend types the call as `Promise<UserInfo>` (`user-info.service.ts:48`), which promises `sub`, `groups`, `authTime`, `locale`, `audience`, `keycloakUrl`, `accountUrl` — fields the backend never sends.
Nothing in the UI consumes `getUserById` yet; if you build the admin UI, introduce a separate `UserProfile` interface on the frontend.

### 8.5 The `groups` and `locale` fields are usually empty
`routes.ts:23` filters Keycloak groups against `claims.groups`, and `buildUserInfo` reads `claims.locale`. Keycloak emits `groups` only under the **`microprofile-jwt`** optional scope and `locale` only under **`organization`** — both are listed in `defaultOptionalClientScopes` (lines 222–228) in the JSON, and per §5 **neither scope exists in the imported realm**, so these fields can never be populated today.
**Symptom:** the user-info page shows roles but an empty Groups list; "Locale" shows `—`. The Vitest fixture (`user-info.service.spec.ts:17-18,23`) pretends they are populated.
**Fix:** request the optional scopes explicitly in `keycloak.login({ scope: 'microprofile-jwt organization' })`, or drop the claims from the UI.

### 8.6 The `defaultGroup` group attribute does nothing
The realm JSON marks group "MyApp users" with attribute `defaultGroup: ["true"]` (lines 85-89). Keycloak's default-group mechanism is a **realm-level** attribute `defaultGroup` pointing at a group id, not an attribute on a group. New users created through the admin console are therefore not added to any group.
**Fix:** add `"attributes": { "defaultGroup": ["users"] }` to the realm object in `infra/myapp-realm.json`.

### 8.7 Misleading comment in `jwt.ts`
Lines 59–60 say Keycloak writes `aud: ["myapp-backend"]` "when the user holds the `myapp-backend-audience` realm role". There is no such realm role (`myapp-realm.json:9-18` defines only `user` and `admin`); the audience comes from the **client scope's protocol mapper**. The Vitest fixture (`user-info.service.spec.ts:17`) repeats the same mistake by listing `myapp-backend-audience` as a role. Correct the comment before someone builds role logic on it.

### 8.8 Dead code to be aware of
- `backend/src/config.ts:22-24` — the `if (!config.backendClientSecret)` guard never fires because the default value is non-empty. It only fires if someone sets `KC_BACKEND_CLIENT_SECRET=` to an empty string.
- `backend/src/jwt.ts:85-93` — `extractRealmRoles`/`hasRealmRole` are used **only** by `test/jwt.spec.ts`; `auth.ts:31` reads `claims.realmRoles` inline. If you extend role checks, use the helpers and make `auth.ts` consistent.
- Realm JSON client roles (`myapp-backend` → `admin`, lines 20-26) and group `backend-service-accounts` (lines 104-109) are declared but unused by any code path.
- `backend/Dockerfile` runs `pnpm install --frozen-lockfile` (dev deps included) in the build stage, then `pnpm install --frozen-lockfile --prod` in the runtime stage — intentional, two installs; each stage starts with `corepack enable` so the `packageManager` pin picks pnpm 12.23.0. Verified: the image builds and the container serves `/api/health`.

### 8.9 Unicode bug in the JWT decoder
`keycloak-auth.service.ts:73-76` decodes the payload with `atob`, which fails for non-Latin1 bytes (Cyrillic, accented names). Real users in a government deployment will hit this.
**Fix:** decode with base64url → bytes → `new TextDecoder('utf-8').decode(...)`. Better: read claims from Keycloak's `/realms/myapp/protocol/openid-connect/userinfo` endpoint instead of decoding the JWT locally.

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

### 8.12 Access tokens in this realm have no `sub` claim (verified, breaks `/api/user-info`)
`routes.ts:22` does `fetchUserProfile(claims.sub as string)`. A live access token for alice (password grant via `myapp-cli`) decodes to:
```json
{"exp":…,"iat":…,"jti":…,"iss":"http://localhost:8080/realms/myapp","aud":"myapp-backend","typ":"Bearer","azp":"myapp-cli","sid":"…","scope":"myapp-backend-audience","realmRoles":["admin","user"]}
```
There is **no `sub`**, no `preferred_username`, no `email`, no `name` — the built-in scopes were dropped at import (§5). The endpoint therefore returns:
```json
{"code":"not_found","message":"User \"undefined\" not found in realm \"myapp\""}
```
The SPA is hit twice by the same defect: `app.component.ts:12` renders `auth.claims()?.['preferred_username']`, which is `undefined` → the header shows a blank username.
**Two ways to fix:**
1. Restore the missing scopes so tokens carry `sub`/`preferred_username`/`email` (declare `profile`, `email`, `basic`, `acr`, `web-origins`, `roles` in `clientScopes` with their protocol mappers, or create them post-import with `kcadm.sh create /client-scopes -r myapp`).
2. Stop deriving the subject from the JWT: verify the token, then resolve the subject from the session (`sid`) / Keycloak's `userinfo`, or pass the user id explicitly. `keycloak-admin.ts` already fetches the authoritative profile; only the id lookup depends on `sub`.

### 8.13 `GET /api/users/:id` can never report roles, attributes, createdAt or lastLogin (verified)
`toUserProfile` (`keycloak-admin.ts:142-151`) reads `user.clientRoleMappings`, `user.attributes`, `user.createdTimestamp`, `user.lastAccess`. Keycloak 26's **single-user representation** (`GET /admin/realms/myapp/users/{id}`) does not contain any of those fields — verified with `jq keys` on a live response: the payload has only `access`, `disableableCredentialTypes`, `email`, `emailVerified`, `enabled`, `firstName`, `id`, `lastName`, `notBefore`, `requiredActions`, `totp`, `username`.
**Symptom:** every `/api/users/:id` response shows `"roles":[]`, `"attributes":{}`, `"createdAt":null`, `"lastLogin":null` — even for alice, who holds `user` and `admin`. The `clientRoleMappings` fallback silently yields `[]` and realm roles are never read at all.
**Fix:** fetch the extras from their dedicated endpoints: `/users/{id}/realm-role-mappings`, `/users/{id}/client-role-mappings`, `/users/{id}/groups`, `/users/{id}/attributes`. (`listGroups()` at `/admin/realms/myapp/groups` works and is what `/api/user-info` uses, so group data is available for the owner — just not for arbitrary users.)

### 8.14 pnpm's isolated layout hides `express-serve-static-core` from the type augmentation (verified, fixed in place)
`auth.ts:5` declares `declare module 'express-serve-static-core'` to attach `authClaims` to Express's `Request`. npm's flat `node_modules` made that module resolvable from the project root, so it worked. pnpm's default `isolated` linker keeps `@types/express-serve-static-core` inside `node_modules/.pnpm`, so `tsc` silently drops the augmentation and every `req.authClaims` access fails with **TS2339** — `pnpm run build` fails and `auth.spec.ts` fails with 5 of 8 tests.
**Fix in place:** `backend/pnpm-workspace.yaml` sets `publicHoistPattern: ["*types*"]`, hoisting all `@types/*` packages into the root `node_modules`. Verified: `pnpm run build` compiles clean and all 8 Jest tests pass, with the source code unchanged.
Do not "fix" this by rewriting the augmentation to target `'express'` — the Router handler types come from `express-serve-static-core`, so that only patches `auth.ts` and leaves `routes.ts` broken.

### 8.15 `KeycloakAuthService.init()` never initializes the Keycloak client (verified in the browser, kills the login path)
`keycloak-auth.service.ts:23-27` constructs `new Keycloak({...})` and sets `authenticated = false`, but never calls `this.keycloak.init(...)`. `keycloak-js` only populates `realm`, `authUrl` and the token state inside `init()`, so:
- `auth.claims()` is permanently `undefined` → the header shows no username (and §8.12 makes it blank for a second reason);
- pressing "Sign in" with a valid form throws `TypeError: Cannot read properties of undefined (reading 'login')` at `keycloak-js/lib/keycloak.js:1289` — reproduced in a browser against `ng serve`. The SPA never reaches Keycloak's login page, so the demo's whole login path is dead and `/user-info` is unreachable.

**Fix:** in `init()`, before setting `authenticated`, call `await this.keycloak.init({ onload: 'check-token' })` — `check-token` restores an existing session, which is what lets the SPA land on `/user-info` after Keycloak redirects back. `init()` is invoked from `provideAppInitializer` (`app.config.ts:18`), so it must finish before the first navigation.

### 8.16 The generated Keycloak Admin REST API client (`backend/keycloak-api/`) — verified
Added 2026-12-07. The backend's Admin API calls (`keycloak-admin.ts`) now use a client generated by **`@openapitools/openapi-generator-cli` 2.44.0** (generator jar 7.28.0, template `typescript-fetch`) from the vendored spec `backend/openapi/keycloak-admin-api.json` (Keycloak 26.0.8, OpenAPI 3.0.3, pinned to the stack's Keycloak version; see `openapi/README.md`). Facts verified by running `pnpm run gen:api`, `pnpm run build`, `pnpm test`, `pnpm run lint`, and a live Keycloak 26.0.8 with the built Docker image:

- **`skipValidateSpec: true` is mandatory.** The Keycloak spec is invalid OpenAPI (`ClientPolicyConditionRepresentation.items` / `ClientPolicyExecutorRepresentation.items`); generation aborts without the flag. Client-policy representations are never used by this backend.
- **`apis/RealmsAdminApi.ts` and the generated `index.ts`/`apis/index.ts` are excluded** via `openapiGeneratorIgnoreList` in `openapitools.json`. The deprecated `/admin/realms/{realm}/testSMTPConnection` operation has an inline request body; the generator imports a model named after the operation (`AdminRealmsRealmTestSMTPConnectionPostRequest`) that it never writes → TS2307 in that file. The `Realms Admin` tag is unused by the backend; `keycloak-api/index.ts` is the hand-written barrel listing the 20 generated API classes.
- **The package's tsconfig relaxes `noUnusedLocals`/`noUnusedParameters`** — unused model-converter imports are inherent to the `typescript-fetch` template (the generator's own tsconfig disables them too). Do not tighten it; generated code lives outside `src/` so the root strict config never sees it.
- **Generated quirks to know:** `ResponseError` exposes the HTTP status as `err.response.status` (not `err.status`); path parameters are camel-cased (`{user-id}` → `userId`); `Configuration.basePath` is the Keycloak URL and `configuration.headers` is merged into every request (that's how the service-account `Authorization` header is injected); the spec declares no OAuth2 schemes, so authentication must come from config headers.
- **The spec omits fields Keycloak 26 returns** (AGENTS.md §8.13): `UserRepresentation` has no `lastAccess`/`lastLogin`; `GET /admin/realms/{realm}/users/{id}` returns no `realmRoles`, `clientRoles`, `attributes`, `createdTimestamp`. `KeycloakUser` extends `UserRepresentation` with `lastLogin?: number` to keep the backend's original response semantics; `toUserProfile` therefore still reports empty `roles`/`attributes`/`createdAt`/`lastLogin` (§8.13 unchanged, fix item 8 in §13 still open).
- **`pnpm run gen:api` requires Java on the host** (the jar runs it); `node:22-alpine` has none, so the generated sources are vendored (committed) and the Dockerfile builds `keycloak-api/dist/` from them. Verified: the image builds and the container serves `/api/health`, `/api/users/:id` (200 with `enabled`, roles/attributes/createdAt/lastLogin empty as §8.13) and `/api/user-info` (200 with `sub`, roles, groups, locale, audience) on the live stack, and the 401/403/404/502 error contract is unchanged.
- **Workspace wiring:** `pnpm-workspace.yaml` declares `packages: [keycloak-api]`; `backend/package.json` depends on `myapp-keycloak-api: workspace:*`; `pnpm run build` = `build:api` + `tsc -p tsconfig.json`. ESLint's lint target is `src test` (generated code is not linted); `.prettierignore` excludes the generated files; `.gitignore` covers `keycloak-api/dist/` (via the `dist/` pattern) and `.openapi-generator/`.

---

## 9. Security notes (read before deploying anything real)

Everything here is demo-grade and deliberately readable:
- Realm import contains **plaintext user passwords** (`Alice123!`, `Bob12345!`), client secrets (`myapp-backend-service-account-secret`, `myapp-cli-secret`), the Keycloak bootstrap admin (`admin`/`admin`) and the Postgres password (`keycloak`). These live in `infra/myapp-realm.json` and `docker-compose.yml` and are checked into any future repo.
- `KC_HTTP_ENABLED: "true"` — Keycloak runs plain HTTP, no TLS, no `KC_HOSTNAME` TLS setup.
- `accessTokenLifespan: 300` (5 min) is reasonable; `ssoSessionMaxLifespan: 36000` (10 h).
- CORS is restricted to a single origin (`http://localhost:4200`); add origins via `ALLOWED_ORIGINS` (comma-separated), never wildcard.
- Privilege model: docker-compose grants the backend's service account the **realm `admin` role**, which (as verified in §5) is a plain non-composite role that grants nothing. The working grant is `realm-management` → `manage-users`, which is **write access** to every user in the realm. The backend code only reads, so prefer `view-users` (read-only) for a read-only API and never grant `realm-management` roles to end users. Alice's realm `admin` role is what `requireRealmRole('admin')` checks in the JWT; it is a *label* for the API, not a Keycloak privilege, and it does not let alice touch the Admin API.
- ROPC (`myapp-cli`, password grant) exists only for curl demos. Do not let it become a login path: it bypasses PKCE and exposes passwords to the client secret.
- Production checklist: TLS + published `KC_HOSTNAME`, secrets from an environment/vault (not the realm JSON), no realm-imported credentials, rotate client secrets, delete `myapp-cli`, audit who holds `admin`.

---

## 10. Coding conventions actually used (follow them)

- **TypeScript strict everywhere.** Backend: `strict`, `noUnusedLocals`, `noUnusedParameters` (`tsconfig.json`). Frontend: `strict`, `strictTemplates`, `noPropertyAccessFromIndexSignature`, `isolatedModules` (`tsconfig.json` + `angularCompilerOptions`).
- **All runtime values in the backend come from env** with defaults that match docker-compose (`config.ts`). Do not hardcode URLs in backend code; frontend config is hardcoded by design (it is a browser constant).
- **Every function and interface has a doc comment** — JSDoc-style, one or two lines, stating *why* the code exists (the comments in `avante.md` asking for JSDoc on complex functions is honored throughout).
- **Errors are always thrown as `ApiError` factories** (`errors.ts`), never as bare `Error`. The response body shape `{ code, message }` is fixed.
- **Naming:** middleware `requireX`, verification `verifyX`, fetch `fetchX`, list `listX`, shaping `buildX`/`toX`.
- **Angular:** standalone components, templates in sibling `.html` files (`templateUrl`), signals (`signal`, `computed`), `inject()` instead of constructor DI, functional guards (`canMatch`), lazy `loadComponent` for the user-info page, zoneless change detection, signal forms (`@angular/forms/signals`). Templates use the new `@if/@else/@for` syntax. No `NgModule`, no lifecycle hooks, no reactive forms (`ReactiveFormsModule`/`FormBuilder` are not used).
- **CSS:** plain global stylesheet in `src/styles.css`, semantic class names (`.login-card`, `.profile-card`, `.badge role/group/verified/unverified`). Accessibility: `role="alert"` on error blocks, labelled inputs.
- **Linting:** ESLint 10 flat config in **both** packages. `frontend/eslint.config.ts` is a TypeScript flat config — it was migrated from the `eslint.config.js` that `ng add @angular-eslint/schematics` generated (2026-11-27; the JS file is deleted, ESLint 10 picks `eslint.config.ts` on its own), with angular-eslint 22.8.0 and `@angular-eslint/builder` wired into `angular.json` as the `lint` target, and uses `@eslint/js` recommended, `typescript-eslint` recommended + stylistic, `angular.configs.tsRecommended` (component/directive selectors must be prefixed `app`), `angular.configs.templateRecommended` and `templateAccessibility` on component templates. `backend/eslint.config.ts` (migrated from `eslint.config.mjs` on 2026-11-27, the same `defineConfig` pattern as the frontend) uses `@eslint/js` recommended, `typescript-eslint` recommended + stylistic, and ignores `dist/**` and its own config file. Both add `eslint-config-prettier` (turns off every rule that conflicts with Prettier) and `eslint-plugin-prettier` with `'prettier/prettier': 'error'`, so formatting is enforced by the linter and `pnpm run lint:fix` reformats the file. Verified: the rule reports formatting errors (`"hello"` → `'hello'`) and `--fix` corrects them; accessibility rules report template issues (`<img>` without `alt`). Gotchas: (1) ESLint 10 rejects **nested `extends`**, so `eslint-plugin-prettier`'s `configs.recommended` preset cannot go in `extends` — register `plugins: { prettier: prettierPlugin }` and set the rule explicitly; (2) in the backend the base `no-unused-vars` does not understand TypeScript parameter properties and flags `ApiError`'s `public readonly status` / `public readonly code`, so it is set to `off` and `@typescript-eslint/no-unused-vars` with `argsIgnorePattern: '^_'` is used (`_next` in `errorHandler` stays legal); (3) `frontend/src/index.html` is plain HTML, not an Angular template — the template parser fails on it, so the `lint` builder's `lintFilePatterns` are `src/**/*.ts` and `src/app/**/*.html`; (4) `eslint.config.ts` in **both** packages is loaded by ESLint 10 through **`jiti`** (ESLint declares it as an *optional peer dependency* and rejects anything below 2.2). pnpm 12 resolves that peer and places jiti inside ESLint's own dependency directory (`node_modules/.pnpm/eslint@10.15.0_jiti@2.7.0…/node_modules/jiti`), so ESLint's config-loader finds it without any hoisting. `jiti` 2.7.0 is pinned explicitly in both `package.json` files (added 2026-11-27) and committed in both lockfiles, so `pnpm install --frozen-lockfile` in the Dockerfiles installs it as well. Without it lint aborts with `The 'jiti' library is required for loading TypeScript configuration files.` Both configs self-ignore their own file. Verified: each TS config produces lint output identical to the JS file it replaced, and both type-check — frontend (TS 6.0.3, needs `--ignoreConfig`) `pnpm exec tsc --noEmit --ignoreConfig --strict --skipLibCheck --target ES2022 --module ES2022 --moduleResolution bundler --esModuleInterop eslint.config.ts`; backend (TS 5.9.3) `pnpm exec tsc --noEmit --strict --noUnusedLocals --noUnusedParameters --target ES2022 --module commonjs --moduleResolution node --esModuleInterop --skipLibCheck eslint.config.ts`.
- **Formatting:** Prettier 3.10.1 in **both** packages (`backend/.prettierrc` and `frontend/.prettierrc` are identical: `singleQuote: true`, `tabWidth: 2`, `semi: true`, `printWidth: 80`, `trailingComma: "all"`, `endOfLine: "lf"` — the first three match the style the repo already had; 80 columns wraps the long lines that were previously written on one line). `.prettierignore` excludes `node_modules/`, build output (`dist/`, `.angular/`), `pnpm-lock.yaml`, `nginx.conf`, `Dockerfile` and `.env.example`. Run `pnpm run format` after edits; `pnpm run format:check` is the gate. Gotchas: (1) `.prettierrc` must be plain JSON — Prettier 3.10 parses comments in it as config keys and prints "Ignored unknown option" warnings; (2) Prettier's method-chain breaking is **non-idempotent** in `backend/src/auth.ts` and `backend/src/server.ts` (a single `--write` pass leaves `res\n.status(...)\n.json({...})` chains that `--check` then flags) — run `pnpm run format` a second time, verified to stabilize both files.
- **Tests:** backend `test/*.spec.ts` runs Jest with `tsconfig.test.json` (loosened `noUnused*`); frontend `src/app/**/*.spec.ts` runs via `ng test` with Vitest. Tests use fakes (fake Express response in `auth.spec.ts`, local RSA key pair in `jwt.spec.ts`, stubbed Keycloak service in `user-info.service.spec.ts`) — no live Keycloak in tests, deliberately.

---

## 11. Commands

**Backend** (in `backend/`):
```bash
pnpm install         # corepack runs the pinned pnpm 12.23.0; layout settings come from pnpm-workspace.yaml
pnpm run gen:api     # regenerates keycloak-api/ from openapi/keycloak-admin-api.json (needs Java; config in openapitools.json)
pnpm run build:api   # tsc -p keycloak-api/tsconfig.json → keycloak-api/dist/
pnpm run build       # build:api + tsc -p tsconfig.json → dist/  (always run before pnpm start)
pnpm run dev        # tsx watch src/server.ts (no dist needed)
pnpm test           # jest (11 tests, ~1.2s, passes)
pnpm run lint       # eslint src test → green (0 problems)
pnpm run lint:fix   # eslint src test --fix
pnpm start          # node dist/server.js  ← requires a fresh build (§8.1)
pnpm run format      # prettier --write: src/**/*.ts, test/**/*.ts, eslint.config.ts, jest.config.js, package.json, tsconfig.json, tsconfig.test.json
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
docker compose up -d           # db → keycloak → provision → backend → frontend
docker compose logs -f keycloak provision
docker compose exec keycloak /opt/keycloak/bin/kcadm.sh config credentials --server http://localhost:8080 --realm master --user admin --password admin
```
Keycloak starts in about 12s. Only `backend` and `frontend` are built locally; `db`, `keycloak` and `provision` come straight from registry images. **I ran `docker compose up -d db keycloak provision` during this handover**: Postgres came up healthy, Keycloak imported the realm successfully (with the 12 scope warnings of §5) and served the OIDC discovery document, but the container stayed **unhealthy** because of the healthcheck bug (§8.11) — so `provision` never ran. The `frontend` image build fails (§8.2). Take the stack down with `docker compose down` (the `keycloak-db` volume keeps the imported realm; `docker compose down -v` resets it).

**Smoke test with curl (uses `myapp-cli`, password grant) — verified outputs:**
```bash
TOKEN=$(curl -s -X POST http://localhost:8080/realms/myapp/protocol/openid-connect/token \
  -d grant_type=password -d client_id=myapp-cli -d client_secret=myapp-cli-secret \
  -d username=alice -d password='Alice123!' | jq -r .access_token)
curl -s http://localhost:3000/api/health                          # {"status":"UP","keycloak":"http://localhost:8080","realm":"myapp"}
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/user-info   # 404 on 2026-11-26 (no `sub` claim, §8.12); the 2026-12-07 re-run of the live stack returned 200 with the full profile (the token carried `sub`)
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/users/bob   # 502 before §5's fix; after granting realm-management/manage-users it returns 200 with a profile whose roles/attributes/createdAt/lastLogin are empty (§8.13)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/nope         # 404 not_found
curl -s http://localhost:3000/api/user-info                       # 401 {"code":"unauthorized","message":"Missing Authorization: Bearer <JWT>"}
# bob's token against /api/users/:id → 403 {"code":"forbidden","message":"Realm role \"admin\" is required"}
```
Decoding the token to confirm the claims (§5):
```bash
node -e "const p=process.argv[1].split('.')[1];console.log(JSON.parse(Buffer.from(p,'base64url').toString('utf8')))" "$TOKEN"
```
`aud` is `"myapp-backend"` and `realmRoles` is `["admin","user"]` — both required by the backend. `sub` is missing (§8.12).

---

## 12. Legacy artifacts and superseded instructions

`avante.md` (30 lines) is a project-instruction prompt written for the **Avante.nvim** AI assistant plugin, with `av2.lua` as its companion Neovim keymap config (Alt+p/Alt+n for history navigation in the `AvanteInput` filetype) and `av.lua` as an empty placeholder. They are developer-tooling files, not application code. **Keep them** — deleting them breaks the author's editor setup.

`avante.md` was written before this project existed and no longer describes it. Its claims conflict with the verified reality, and per the handover rules the conflicting parts are replaced here:

| `avante.md` claim | Reality (this document) |
|---|---|
| "scalable e-commerce platform targeting big government businesses" | Keycloak auth demo with two pages and three REST endpoints (§1) |
| "backend: nodejs, postgres" | backend is Node/Express 5; PostgreSQL is **Keycloak's** datastore only, the application has no database (§4) |
| "java, JavaEE" expertise | no Java code, no JavaEE stack anywhere in the repo |
| "testing: jest" | Jest for the backend **and** Vitest for the frontend (§10) |
| "angular … hooks patterns" | Angular 22 with signals, zoneless change detection, standalone components, functional guards — no lifecycle hooks (§10) |
| "following angular best practices" | honored, but the frontend's dependency pins are incompatible with Angular 22 (§8.2) |
| "deployment: docker" | correct and implemented: `docker-compose.yml` + two Dockerfiles (§3) |
| "self-documenting code, clear names, JSDoc" | correct, continue (§10) |
| "follow the existing folder structure" | correct, see §2 |

AGENTS.md takes precedence over `avante.md`. If an AI agent is configured to read `avante.md`, point it at AGENTS.md instead (the project prompt file Avante reads is the one to update when the project changes).

---

## 13. What I expected to do and did not (open work)

In rough priority order — 1 to 4 are the blockers that keep the demo from working at all:

1. **Fix `infra/keycloak-healthcheck.sh`** (§8.11, one line: strip the `\r`). Without it Keycloak is permanently unhealthy and `provision` never runs.
2. **Fix the `provision` grant** (§5) to `--cclientid realm-management --rolename manage-users` (or `view-users` for read-only). Verified: this is what makes the Admin API, and therefore `/api/users/:id` and `/api/user-info`, work.
3. **Restore the built-in client scopes** (§5, §8.12) so tokens carry `sub`, `preferred_username` and `email`. Without it `GET /api/user-info` returns 404 and the SPA header is blank.
4. **Fix the frontend dependency pins** (§8.2) — **done**: `package.json` pins `typescript ^6.0.0` and `vitest ^5.1.2` (installed 6.0.3 and 5.1.2), the lockfile is refreshed, `pnpm run build` and `pnpm test` are green, and `frontend/Dockerfile`'s `RUN pnpm run build` is unblocked (the image build itself has not been run).
5. **Add a `prestart` script** (`"prestart": "pnpm run build"`) so `pnpm start` can never run a stale `dist/` (§8.1 — the rebuild itself is done).
6. **Initialize git** — **done** during this handover (`git init -b main`, 48 files committed, tag `backend-working`). A changelog is still missing; `result.md` is the closest thing to one.
7. **Fix the login UX** (§8.3) — remove the dead password field.
8. **Fix `toUserProfile`** (§8.13) so `roles`, `attributes`, `createdAt` and `lastLogin` come from the dedicated Admin API endpoints (`realm-role-mappings`, `client-role-mappings`, `groups`, `attributes`) instead of fields the single-user representation doesn't have.
9. **Add an admin page** using `GET /api/users/:id`, with a frontend type that matches `toUserProfile` (§8.4) after item 8 is fixed.
10. **Decide on `groups`/`locale`** (§8.5) — request the optional scopes (which requires fix #3 first) or drop the fields.
11. **Add a backend healthcheck** to docker-compose (§8.10). Note that `/api/health` reports UP even when the Admin API is unusable (§5) — make the probe check the Admin API, not just token issuance.
12. **Add integration tests**: the current Jest suite covers JWT verification and role middleware only. Nothing tests `routes.ts`, `keycloak-admin.ts` (Admin API calls), the error handler, or CORS. A `supertest` suite against `createApp()` with a stubbed Keycloak is the natural next step.
13. **Production hardening** (§9) — TLS, secrets out of the realm JSON, scoped admin privileges, remove `myapp-cli`.
14. **Replace `atob` JWT decoding** (§8.9).
15. **Real application data**: if MyApp is to become the e-commerce platform described in `avante.md`, this stack provides identity only. A Postgres schema, an ORM, and a second database service in docker-compose are entirely missing.
16. **Initialize the Keycloak client** (§8.15, one line in `KeycloakAuthService.init()`) — without it `/login`'s "Sign in" throws a TypeError inside `keycloak-js` and the SPA never reaches Keycloak's login page.

---

## 14. Verification checklist after any change

Status legend: **green** = I ran it and it passed; **BLOCKED** = I ran it and it fails today. Most of these were executed during this handover against a live stack; `jq`, `curl` and `psql` are installed on this machine, so the smoke test runs from the host.

```bash
cd backend && pnpm install && pnpm run build && pnpm test   # green (11 tests pass; build = build:api + tsc)
cd backend && pnpm exec tsc -p tsconfig.json --noEmit       # green
cd backend && pnpm run gen:api                              # green (Java on the host; regenerates keycloak-api/, §8.16)
cd backend && pnpm run build:api                            # green (keycloak-api/dist/ compiles with the relaxed tsconfig)
cd backend && pnpm run lint                                 # green (0 problems)
cd backend && pnpm run format && pnpm run format:check      # green only after running format twice (§10 gotcha 2)
cd backend && pnpm run build && pnpm exec tsc -p tsconfig.json --outDir /tmp/opencode-check && diff dist/keycloak-admin.js /tmp/opencode-check/keycloak-admin.js   # §8.1 staleness check, must be identical
cd frontend && pnpm install                                 # green (pins fixed, §8.2)
cd frontend && pnpm run build                               # green
cd frontend && pnpm test                                    # green (7 tests: 6 login + 1 user-info)
cd frontend && pnpm run lint                                # green ("All files pass linting")
cd frontend && pnpm run format:check                        # green (exit 0, all files formatted)
cd backend && docker build -t myapp-backend-pnpm .          # green (corepack + pnpm 12.23.0; the build stage compiles keycloak-api/ and src/; re-verified 2026-12-07, container serves /api/health, /api/user-info and /api/users/:id against a live Keycloak)
docker compose config                                   # green
docker compose up -d db keycloak                        # 2026-12-07: container healthy, `provision` ran and granted realm-management → view-users; §8.11's permanent exit-1 did not recur this run
docker compose exec keycloak bash /opt/keycloak/healthcheck.sh   # exit 1 on 2026-11-26 (§8.11)
docker compose exec keycloak /opt/keycloak/bin/kcadm.sh config credentials --server http://localhost:8080 --realm master --user admin --password admin   # green
docker compose exec keycloak /opt/keycloak/bin/kcadm.sh get-roles -r myapp --uusername service-account-myapp-backend --cclientid realm-management   # green, shows `manage-users` after §5's grant; empty on a fresh import
node -e "...decode the JWT payload…"                    # claims of a live token (§11)
curl /api/health, /api/user-info as alice, /api/users/bob as alice, /api/nope, /api/user-info without a token   # verified outputs in §11
```
After editing `infra/myapp-realm.json`: restart Keycloak (`docker compose restart keycloak`) so `--import-realm` re-applies, then re-run the curl smoke test, then re-check the `realmRoles` and `aud` claims. If you change docker-compose, run `docker compose config` before `up`.
