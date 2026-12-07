# Vendored Keycloak Admin REST API OpenAPI spec

`openapi.json` is the OpenAPI document of the Keycloak Admin REST API, vendored
(pinned) into this repository so the endpoint definitions the backend uses can be
checked offline against a stable reference.

- **Version-pinned URLs:** `docs-api/26.0/rest-api/openapi.json` returns 404; Keycloak
  serves the document only from `latest`. Refresh with:

  ```bash
  curl -sL https://www.keycloak.org/docs-api/latest/rest-api/openapi.json \
    -o openapi.json
  ```

- **The backend does not consume this document.** Its Admin REST client
  (`backend/rests/src/keycloak-api.ts`) is hand-written: URLs, path and query
  parameters and response interfaces are declared in the source. The OpenAPI types
  (`backend/rests/src/keycloak-admin-api.d.ts`) and the `gen:api` script that
  generated them were removed on 2026-12-07.

- `pnpm run gen:api` in this package generates a `typescript-fetch` client into
  `src/api`, which nothing in the backend imports. It is kept as reference tooling;
  deleting the package is a separate decision.

What the spec covers: the Admin REST API (`{base url}/admin/realms`). It does not
cover the OIDC endpoints the backend also uses — the token endpoint in
`getServiceAccountToken` and the discovery/JWKS in `jwt.ts` — so those stay plain
`fetch` calls.
