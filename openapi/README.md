# Vendored Keycloak Admin REST API OpenAPI spec

`openapi.json` is the OpenAPI 3.0.3 document of the Keycloak Admin REST API,
vendored (pinned) into this repository so code generation is reproducible and offline.

- **Source:** <https://www.keycloak.org/docs-api/26.0.8/rest-api/openapi.json>
- **Pin:** the version Keycloak this demo runs (`keycloak/keycloak:26.0` in `docker-compose.yml`,
  i.e. 26.0.8). Keycloak publishes the spec only for its exact version; `docs-api/latest/...`
  tracks the newest release (26.7 line) and must not be used while the stack runs 26.0.8.
- **Copyright:** © the Keycloak authors, Apache License 2.0.
- **Do not hand-edit.** Refresh by downloading the pinned URL, then run `pnpm clean:spec`:

```bash
curl -sL https://www.keycloak.org/docs-api/latest/rest-api/openapi.json \
  -o openapi.json
pnpm clean:spec
```
