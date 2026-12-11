import { Router } from 'express';
import { config } from './config';
import { requireAuth, requireRealmRole } from './auth';
import { getServiceAccountToken } from './keycloak-api';
import {
  buildUserInfo,
  fetchUserProfile,
  toUserProfile,
  listGroups,
} from './keycloak-admin2';

/**
 * REST routes of the MyApp backend.
 * All /api routes require a Keycloak access token issued for this API's
 * audience (myapp-backend), except /api/health.
 */
export const apiRouter = Router();

/** GET /api/health – unauthenticated liveness probe (used by docker healthchecks). */
apiRouter.get('/health', async (_req, res) => {
  await getServiceAccountToken();
  res.json({ status: 'UP', keycloak: config.keycloakUrl, realm: config.realm });
});

/** GET /api/user-info – profile of the logged-in user, assembled from JWT claims and Keycloak. */
apiRouter.get(
  '/user-info',
  requireAuth,
  requireRealmRole('user'),
  async (req, res) => {
    const claims = req.authClaims!;
    const profile = await fetchUserProfile(claims.sub as string);

    const groups = await listGroups();
    console.log('groups', groups);
    console.log('profile.groups', profile.groups);

    // FIXME: +++ remove old code
    // const groups = (await listGroups()).filter(
    //   (group) =>
    //     group.id && (claims.groups as string[] | undefined)?.includes(group.id),
    // );
    // res.json(buildUserInfo(claims, profile, groups));
    // FIXME: --- remove old code
    //
    // Keycloak puts `groups` in the JWT only under the optional microprofile-jwt
    // scope (§8.5), which the SPA does not request, so the memberships come from
    // the Admin REST endpoint `…/users/{user-id}/groups`.
    // res.json(buildUserInfo(claims, profile, profile.groupMembers));
    res.json(buildUserInfo(claims, profile, groups));
  },
);

/** GET /api/users/:id – admin-only profile lookup of any realm user via the Keycloak Admin REST API. */
apiRouter.get(
  '/users/:id',
  requireAuth,
  requireRealmRole('admin'),
  async (req, res) => {
    const profile = await fetchUserProfile(String(req.params.id));
    res.json(toUserProfile(profile));
  },
);
