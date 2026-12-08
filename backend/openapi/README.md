# Vendored Keycloak Admin REST API OpenAPI spec

`keycloak-admin-api.json` is the OpenAPI 3.0.3 document of the Keycloak Admin REST API,
vendored (pinned) into this repository so code generation is reproducible and offline.

- **Source:** <https://www.keycloak.org/docs-api/26.0.8/rest-api/openapi.json>
- **Pin:** the version Keycloak this demo runs (`keycloak/keycloak:26.0` in `docker-compose.yml`,
  i.e. 26.0.8). Keycloak publishes the spec only for its exact version; `docs-api/latest/...`
  tracks the newest release (26.7 line) and must not be used while the stack runs 26.0.8.
- **Copyright:** © the Keycloak authors, Apache License 2.0.
- **Do not hand-edit.** Refresh by downloading the pinned URL, then regenerate:

```bash
curl -sL -o openapi/keycloak-admin-api.json \
  https://www.keycloak.org/docs-api/<version>/rest-api/openapi.json
pnpm run gen:api   # regenerates keycloak-api/ from this file
pnpm run build:api && pnpm run build
```

## Why `skipValidateSpec` is set

The Keycloak spec is not a clean OpenAPI document (keycloak/keycloak issue #40400). Without
`--skip-validate-spec` the generator aborts with:

```
Errors:
	-attribute components.schemas.ClientPolicyConditionRepresentation.items is missing
	-attribute components.schemas.ClientPolicyExecutorRepresentation.items is missing
```

Both schemas are `type: object` with an `items` attribute, which OpenAPI 3 does not allow. The
generator defaults the missing array inner type to `String`; the affected representations
(`ClientPolicyConditionRepresentation`, `ClientPolicyExecutorRepresentation`) belong to client
policies, which this backend never calls.

## Known quirks of the generated client

- **`RealmsAdminApi.ts` is excluded.** The deprecated operation
  `/admin/realms/{realm}/testSMTPConnection` has an inline `application/json` request body; the
  generator names a model after the operation (`AdminRealmsRealmTestSMTPConnectionPostRequest`)
  but never writes the model file, so the generated API fails to compile with TS2307. The
  `Realms Admin` tag is not used by this backend, so the file is dropped through
  `.openapi-generator-ignore` (see `openapitools.json`).
- **`docs/**` is excluded** — the generator writes 128 markdown pages that duplicate the Keycloak
  API reference.
- **The spec declares fields the live Keycloak 26 API omits.** `GET /admin/realms/{realm}/users/{id}`
  does not return `realmRoles`, `clientRoles`, `attributes`, `createdTimestamp` or `lastAccess`
  (AGENTS.md §8.13); the generated types therefore describe the documented contract, not the
  payload the backend receives.
