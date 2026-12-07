import type { JWTPayload } from 'jose';
import { config } from './config';
import {
  getRealmRoleMappings,
  getGroups,
  getUser,
  getUserAttributes,
  getUserGroups,
  getServiceAccountToken,
  type KeycloakGroup,
  type KeycloakUser,
} from './keycloak-api';

/**
 * Full profile of a realm user: Keycloak's `UserRepresentation` from
 * GET `/admin/realms/{realm}/users/{user-id}` enriched with the data that endpoint
 * does not carry (§8.13) — realm roles, group memberships and attributes read from
 * their dedicated Admin REST endpoints.
 */
export interface KeycloakUserProfile extends KeycloakUser {
  /** Realm role names from GET `…/users/{user-id}/role-mappings/realm`. */
  realmRoles: string[];
  /** Group memberships from GET `…/users/{user-id}/groups` (the representation's
   * `groups` field holds group ids only, so the memberships are kept under a
   * separate name). */
  groupMembers: KeycloakGroup[];
  /** Attributes from GET `…/users/{user-id}/unmanagedAttributes`. */
  attributes: Record<string, string[]>;
}

/** Response shape of `GET /api/user-info` (JWT claims + the Keycloak profile). */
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

/** Response shape of `GET /api/users/:id` (the Keycloak profile, no JWT claims). */
export interface UserProfile {
  id: string;
  username: string;
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  emailVerified: boolean;
  enabled: boolean;
  roles: string[];
  groups: { id: string; name: string }[];
  attributes: Record<string, string[]>;
  createdAt: string | null;
  lastLogin: string | null;
}

/**
 * Assembles the profile of one realm user from the Admin REST endpoints declared
 * in `keycloak-api.ts` (§8.13): representation + realm roles + groups + attributes.
 * The requests run in parallel; the first failure — a 404 on the user — is the
 * error the API reports.
 * @throws ApiError 404 `not_found` / 502 `keycloak_upstream_error`
 */
export async function fetchUserProfile(
  userId: string,
): Promise<KeycloakUserProfile> {
  // The token is fetched once, so the four parallel requests share it
  // (a service-account request per endpoint would be wasted).
  await getServiceAccountToken();
  const [user, roleMappings, groupMembers, attributes] = await Promise.all([
    getUser(userId),
    getRealmRoleMappings(userId),
    getUserGroups(userId),
    getUserAttributes(userId),
  ]);
  return {
    ...user,
    realmRoles: roleMappings.map((role) => role.name ?? '').filter(Boolean),
    groupMembers,
    attributes,
  };
}

/** GET `/admin/realms/{realm}/groups` – top-level groups of the realm. */
export async function listGroups(): Promise<KeycloakGroup[]> {
  return getGroups();
}

/** Converts epoch milliseconds into an ISO timestamp, null when absent. */
export function isoTimestamp(epochMillis: number | undefined): string | null {
  return epochMillis ? new Date(epochMillis).toISOString() : null;
}

/** Builds the response of `GET /api/user-info` from JWT claims + Keycloak profile. */
export function buildUserInfo(
  claims: JWTPayload,
  profile: KeycloakUserProfile,
  groups: KeycloakGroup[],
): UserInfo {
  const { aud } = claims;
  const username = profile.username!;
  return {
    sub: profile.id ?? username,
    username,
    fullName:
      `${profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim() || username,
    firstName: profile.firstName ?? null,
    lastName: profile.lastName ?? null,
    email: profile.email ?? null,
    emailVerified: Boolean(profile.emailVerified),
    roles: (claims.realmRoles as string[] | undefined) ?? profile.realmRoles,
    groups: groups.map((group) => ({ id: group.id!, name: group.name! })),
    attributes: profile.attributes,
    createdAt: isoTimestamp(profile.createdTimestamp),
    // Keycloak exposes no last-login field on the single-user representation (§8.13);
    // `lastAccess` lives on the sessions resource (`…/users/{user-id}/sessions`).
    lastLogin: null,
    authTime: typeof claims.auth_time === 'number' ? claims.auth_time : null,
    locale: typeof claims.locale === 'string' ? claims.locale : null,
    audience: typeof aud === 'string' ? [aud] : (aud ?? []),
    keycloakUrl: config.keycloakUrl,
    accountUrl: `${config.keycloakUrl}/realms/${config.realm}/user/${profile.id ?? username}`,
  };
}

/** Response shape of `GET /api/users/:id` (Keycloak profile + dedicated endpoints). */
export function toUserProfile(profile: KeycloakUserProfile): UserProfile {
  const username = profile.username!;
  return {
    id: profile.id ?? username,
    username,
    fullName:
      `${profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim() || username,
    firstName: profile.firstName ?? null,
    lastName: profile.lastName ?? null,
    email: profile.email ?? null,
    emailVerified: Boolean(profile.emailVerified),
    enabled: Boolean(profile.enabled),
    roles: profile.realmRoles,
    groups: profile.groupMembers.map((group) => ({
      id: group.id!,
      name: group.name!,
    })),
    attributes: profile.attributes,
    createdAt: isoTimestamp(profile.createdTimestamp),
    // No last-login field exists in the single-user representation (§8.13); the
    // sessions resource carries `lastAccess` per session.
    lastLogin: null,
  };
}
