import { config } from './config';
import { notFound, upstreamError } from './errors';

/**
 * Keycloak's role representation, as returned by the realm- and client-role
 * mapping endpoints of the Admin REST API.
 */
export interface KeycloakRole {
  id?: string;
  name?: string;
  description?: string;
  composite?: boolean;
  /** Present on client role mappings: the client the role belongs to. */
  clientId?: string;
}

/** Keycloak's group representation, returned by the realm's Groups resource. */
export interface KeycloakGroup {
  id?: string;
  name?: string;
  path?: string;
  attributes?: Record<string, string[]>;
}

/**
 * Keycloak's single-user representation (GET `/admin/realms/{realm}/users/{user-id}`).
 * It carries no realm roles, group memberships, attributes, client role mappings,
 * created timestamp or last access — those live on dedicated endpoints (§8.13).
 */
export interface KeycloakUser {
  id?: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  emailVerified?: boolean;
  enabled?: boolean;
  createdTimestamp?: number;
  notBefore?: number;
  requiredActions?: string[];
  disableableCredentialTypes?: string[];
  totp?: boolean;
}

/**
 * Query parameters of an Admin REST GET. Keycloak reads array parameters as
 * repeated `name=value` pairs.
 */
export type AdminQuery = Record<
  string,
  string | number | boolean | (string | number | boolean)[]
>;

/** Cache of the backend service-account token (client_credentials grant). */
let serviceAccountToken: { value: string; expiresAt: number } | null = null;

/** Drops the cached token so the next request fetches a fresh one (Keycloak 401). */
export function invalidateServiceAccountToken(): void {
  serviceAccountToken = null;
}

/**
 * Fetches (and caches) the backend's own service-account access token.
 * The OIDC token endpoint is not part of the Admin REST API, so it stays a plain
 * form-encoded request (Keycloak 26 has no `/realms/{realm}/token` shorthand).
 */
export async function getServiceAccountToken(): Promise<string> {
  if (
    serviceAccountToken &&
    // до истечения токена осталось больше 10 секунд
    Date.now() < serviceAccountToken.expiresAt - 10_000
  ) {
    return serviceAccountToken.value;
  }
  const response = await fetch(
    `${config.keycloakUrl}/realms/${config.realm}/protocol/openid-connect/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: config.backendClientId,
        client_secret: config.backendClientSecret,
      }),
    },
  );
  if (!response.ok) {
    throw upstreamError(
      `Keycloak rejected the service-account token request: HTTP ${response.status}`,
    );
  }
  const json = await response.json();
  serviceAccountToken = {
    value: json.access_token,
    expiresAt: Date.now() + json.expires_in * 1000,
  };
  return serviceAccountToken.value;
}

/** Builds an Admin REST GET URL: fills the path and appends the query. */
function adminUrl(path: string, query?: AdminQuery): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    // Keycloak reads array query parameters as repeated `name=value` pairs.
    if (Array.isArray(value)) {
      for (const item of value) {
        search.append(name, String(item));
      }
    } else {
      search.append(name, String(value));
    }
  }
  const qs = search.toString();
  return `${config.keycloakUrl}${path}${qs ? `?${qs}` : ''}`;
}

/** Sends one Admin REST GET with a bearer token, without status mapping. */
async function request(
  path: string,
  query: AdminQuery | undefined,
  token: string,
): Promise<Response> {
  return fetch(adminUrl(path, query), {
    headers: { Authorization: `Bearer ${token}` },
  });
}

/**
 * Maps Keycloak's HTTP status onto the API's error contract (`errors.ts`):
 * 404 → `not_found` (the Admin API reports unknown users with 404), every other
 * non-2xx → 502 `keycloak_upstream_error` (a 403 means the service account lacks
 * Admin API permissions, which is not the caller's fault).
 */
function assertOk(path: string, response: Response): void {
  if (response.ok) {
    return;
  }
  if (response.status === 404) {
    // The user id is the only path segment worth naming in the 404 message.
    const userId = path.match(/\/users\/([^/]+)/)?.[1];
    throw notFound(
      userId
        ? `User "${userId}" not found in realm "${config.realm}"`
        : `${path} not found in realm "${config.realm}"`,
    );
  }
  throw upstreamError(
    `Keycloak Admin API responded with HTTP ${response.status}`,
  );
}

/**
 * Calls one Admin REST GET with the backend's service-account token.
 * A 401 (Keycloak revoked the token) drops the cache and retries once.
 * @throws ApiError 404 `not_found` / 502 `keycloak_upstream_error`
 */
export async function adminGet<T>(
  path: string,
  query?: AdminQuery,
): Promise<T> {
  const token = await getServiceAccountToken();
  let response = await request(path, query, token);
  if (response.status === 401) {
    invalidateServiceAccountToken();
    response = await request(path, query, await getServiceAccountToken());
  }
  assertOk(path, response);
  return response.json();
}

/** The single-user resource of the realm: `/admin/realms/{realm}/users/{user-id}`. */
function usersPath(userId: string): string {
  return `/admin/realms/${config.realm}/users/${encodeURIComponent(userId)}`;
}

/** GET `/admin/realms/{realm}/users/{user-id}` – the user's representation (§8.13). */
export async function getUser(userId: string): Promise<KeycloakUser> {
  return adminGet<KeycloakUser>(usersPath(userId));
}

/** GET `…/users/{user-id}/role-mappings/realm` – the user's realm roles. */
export async function getRealmRoleMappings(
  userId: string,
): Promise<KeycloakRole[]> {
  return adminGet<KeycloakRole[]>(`${usersPath(userId)}/role-mappings/realm`);
}

/** GET `…/users/{user-id}/groups` – the user's group memberships (§8.5). */
export async function getUserGroups(userId: string): Promise<KeycloakGroup[]> {
  return adminGet<KeycloakGroup[]>(`${usersPath(userId)}/groups`);
}

/** GET `…/users/{user-id}/unmanagedAttributes` – the user's attributes. */
export async function getUserAttributes(
  userId: string,
): Promise<Record<string, string[]>> {
  return adminGet<Record<string, string[]>>(
    `${usersPath(userId)}/unmanagedAttributes`,
  );
}

/** GET `/admin/realms/{realm}/groups` – top-level groups of the realm. */
export async function getGroups(search?: string): Promise<KeycloakGroup[]> {
  const query: AdminQuery = { briefRepresentation: true };
  if (search) {
    query.search = search;
  }
  return adminGet<KeycloakGroup[]>(
    `/admin/realms/${config.realm}/groups`,
    query,
  );
}

/** GET `…/users/{user-id}/role-mappings/clients/{client-id}` – the user's client roles.
 * `client-id` is the client's UUID ("client id, not clientId"), so the caller must
 * look it up in the Clients resource. */
export async function fetchClientRoleMappings(
  userId: string,
  clientUuid: string,
): Promise<KeycloakRole[]> {
  return adminGet<KeycloakRole[]>(
    `${usersPath(userId)}/role-mappings/clients/${clientUuid}`,
  );
}
