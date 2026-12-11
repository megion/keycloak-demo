import type { JWTPayload } from 'jose';
import {
  Configuration,
  GroupsApi,
  UsersApi,
  ResponseError,
  type GroupRepresentation,
  type UserRepresentation,
} from '@myapp/keycloak-api';
import { config } from './config';
import { notFound, upstreamError } from './errors';

/**
 * Keycloak Admin REST API access through the generated OpenAPI client
 * (`keycloak-api/`, produced by `pnpm run gen:api` from
 * `openapi/keycloak-admin-api.json`). The types are Keycloak's documented
 * representations; what Keycloak 26 actually sends for a single user is
 * smaller than the spec (AGENTS.md §8.13).
 */

/**
 * The documented single-user representation, extended with `lastLogin` —
 * the field Keycloak's Java UserRepresentation returns (as `lastAccess`)
 * but the OpenAPI document omits.
 */
export type KeycloakUser = UserRepresentation & { lastLogin?: number };

/** One item of GET /admin/realms/{realm}/groups (OpenAPI GroupRepresentation). */
export type KeycloakGroup = GroupRepresentation;

export interface UserInfo {
  sub: string;
  username: string;
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  emailVerified: boolean;
  roles: string[];
  groups: { id: string; name: string }[];
  attributes: Record<string, string[]>;
  createdAt: string | null;
  lastLogin: string | null;
  authTime: number | null;
  locale: string | null;
  audience: string[];
  keycloakUrl: string;
  accountUrl: string;
}

/** Cache of the backend service-account token (client_credentials grant). */
let serviceAccountToken: { value: string; expiresAt: number } | null = null;

/** Fetches (and caches) the backend's own service-account access token. */
export async function getServiceAccountToken(): Promise<string> {
  if (
    serviceAccountToken &&
    Date.now() < serviceAccountToken.expiresAt - 10_000
  ) {
    return serviceAccountToken.value;
  }
  // Keycloak 26 no longer serves the /realms/{realm}/token shorthand; the
  // client-credentials grant goes through the standard OIDC token endpoint.
  const res = await fetch(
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
  if (!res.ok) {
    throw upstreamError(
      `Service account token request failed: ${res.status} ${res.statusText}`,
    );
  }
  const body = (await res.json()) as {
    access_token: string;
    expires_in: number;
  };
  serviceAccountToken = {
    value: body.access_token,
    expiresAt: Date.now() + body.expires_in * 1000,
  };
  return serviceAccountToken.value;
}

/** Admin API client authenticated with the service-account token. */
async function adminApi(): Promise<{ users: UsersApi; groups: GroupsApi }> {
  const configuration = new Configuration({
    basePath: config.keycloakUrl,
    headers: { Authorization: `Bearer ${await getServiceAccountToken()}` },
  });
  return {
    users: new UsersApi(configuration),
    groups: new GroupsApi(configuration),
  };
}

/** Converts epoch milliseconds into an ISO timestamp, null when absent. */
export function isoTimestamp(epochMillis: number | undefined): string | null {
  return epochMillis ? new Date(epochMillis).toISOString() : null;
}

/** Builds the response of GET /api/user-info from JWT claims + Keycloak profile. */
export function buildUserInfo(
  claims: JWTPayload,
  user: KeycloakUser,
  groups: KeycloakGroup[],
): UserInfo {
  const { aud } = claims;
  return {
    sub: user.id ?? '',
    username: user.username ?? '',
    fullName:
      `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() ||
      (user.username ?? ''),
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    email: user.email ?? null,
    emailVerified: Boolean(user.emailVerified),
    roles: (claims.realmRoles as string[] | undefined) ?? user.realmRoles ?? [],
    groups: groups.map((group) => ({ id: group.id!, name: group.name! })),
    attributes: user.attributes ?? {},
    createdAt: isoTimestamp(user.createdTimestamp),
    lastLogin: isoTimestamp(user.lastLogin),
    authTime: typeof claims.auth_time === 'number' ? claims.auth_time : null,
    locale: typeof claims.locale === 'string' ? claims.locale : null,
    audience: typeof aud === 'string' ? [aud] : (aud ?? []),
    keycloakUrl: config.keycloakUrl,
    accountUrl: `${config.keycloakUrl}/realms/${config.realm}/user/${user.id}`,
  };
}

/** Fetches a single realm user by id (GET /admin/realms/{realm}/users/{user-id}). */
export async function fetchUserProfile(userId: string): Promise<KeycloakUser> {
  const { users } = await adminApi();
  try {
    return await users.adminRealmsRealmUsersUserIdGet({
      realm: config.realm,
      userId,
    });
  } catch (err) {
    if (err instanceof ResponseError) {
      if (err.response.status === 404) {
        throw notFound(`User "${userId}" not found in realm "${config.realm}"`);
      }
      throw upstreamError(
        `Keycloak Admin API responded with HTTP ${err.response.status} for user "${userId}"`,
      );
    }
    throw upstreamError(
      `Keycloak Admin API is unreachable: ${(err as Error).message}`,
    );
  }
}

/** Fetches every group in the realm (GET /admin/realms/{realm}/groups). */
export async function listGroups(): Promise<KeycloakGroup[]> {
  const { groups } = await adminApi();
  try {
    return await groups.adminRealmsRealmGroupsGet({ realm: config.realm });
  } catch (err) {
    if (err instanceof ResponseError) {
      throw upstreamError(
        `Keycloak Admin API responded with HTTP ${err.response.status} for groups`,
      );
    }
    throw upstreamError(
      `Keycloak Admin API is unreachable: ${(err as Error).message}`,
    );
  }
}

/** Response shape of GET /api/users/:id (Keycloak Admin API profile only). */
export function toUserProfile(user: KeycloakUser): {
  id: string;
  username: string;
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  emailVerified: boolean;
  enabled: boolean;
  roles: string[];
  attributes: Record<string, string[]>;
  createdAt: string | null;
  lastLogin: string | null;
} {
  return {
    id: user.id ?? '',
    username: user.username ?? '',
    fullName:
      `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() ||
      (user.username ?? ''),
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    email: user.email ?? null,
    emailVerified: Boolean(user.emailVerified),
    enabled: Boolean(user.enabled),
    roles: user.realmRoles ?? [],
    attributes: user.attributes ?? {},
    createdAt: isoTimestamp(user.createdTimestamp),
    lastLogin: isoTimestamp(user.lastLogin),
  };
}
