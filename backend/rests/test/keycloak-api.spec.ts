import { beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import {
  adminGet,
  fetchClientRoleMappings,
  getUser,
  invalidateServiceAccountToken,
  getServiceAccountToken,
} from '../src/keycloak-api';
import {
  fetchUserProfile,
  listGroups,
  toUserProfile,
} from '../src/keycloak-admin';

/** Minimal stand-in for a fetch Response (no real network in unit tests, §10). */
function stubResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

/** Records every Admin REST call the backend makes and answers it in order. */
function stubFetch(responses: { status: number; body: unknown }[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  let index = 0;
  const mock = vi.fn(async (input: string, init?: RequestInit) => {
    calls.push({ url: input, init: init ?? {} });
    const response = responses[index] ?? { status: 200, body: [] };
    index += 1;
    return stubResponse(response.status, response.body);
  });
  global.fetch = mock as unknown as typeof fetch;
  return { mock, calls };
}

/** The response a service-account token request (client_credentials) expects. */
const TOKEN = {
  status: 200,
  body: { access_token: 'svc-token', expires_in: 300 },
};

beforeEach(() => invalidateServiceAccountToken());

describe('getServiceAccountToken', () => {
  it('caches the token while it has more than 10 seconds left', async () => {
    const { mock } = stubFetch([TOKEN]);
    const first = await getServiceAccountToken();
    const second = await getServiceAccountToken();
    expect(first).toBe('svc-token');
    expect(second).toBe('svc-token');
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('requests a new token when the cached one is about to expire', async () => {
    const short = { status: 200, body: { access_token: 'a', expires_in: 5 } };
    const long = { status: 200, body: { access_token: 'b', expires_in: 300 } };
    const { mock } = stubFetch([short, long]);
    expect(await getServiceAccountToken()).toBe('a');
    expect(await getServiceAccountToken()).toBe('b');
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('maps a rejected token request to 502 keycloak_upstream_error', async () => {
    stubFetch([{ status: 400, body: {} }]);
    await expect(getServiceAccountToken()).rejects.toMatchObject({
      status: 502,
      code: 'keycloak_upstream_error',
    });
  });
});

describe('adminGet', () => {
  it('builds the URL from the Admin REST path', async () => {
    const { calls } = stubFetch([
      TOKEN,
      { status: 200, body: { id: 'alice' } },
    ]);
    const user = await getUser('alice');
    expect(user.id).toBe('alice');
    expect(calls[1].url).toBe(
      `${config.keycloakUrl}/admin/realms/myapp/users/alice`,
    );
    expect(calls[1].init.headers).toEqual({
      Authorization: 'Bearer svc-token',
    });
  });

  it('appends query parameters and encodes them', async () => {
    const { calls } = stubFetch([TOKEN, { status: 200, body: [] }]);
    await adminGet('/admin/realms/myapp/groups', {
      briefRepresentation: true,
      search: 'My App',
    });
    expect(calls[1].url).toBe(
      // URLSearchParams encodes a space as `+` (form-url-encoded style).
      `${config.keycloakUrl}/admin/realms/myapp/groups?briefRepresentation=true&search=My+App`,
    );
  });

  it('fills array query parameters as repeated pairs', async () => {
    const { calls } = stubFetch([TOKEN, { status: 200, body: [] }]);
    await adminGet('/admin/realms/myapp/groups', {
      role: ['user', 'admin'],
    });
    expect(calls[1].url).toBe(
      `${config.keycloakUrl}/admin/realms/myapp/groups?role=user&role=admin`,
    );
  });

  it('maps an unknown user to 404 not_found', async () => {
    stubFetch([TOKEN, { status: 404, body: {} }]);
    await expect(getUser('nope')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
      message: 'User "nope" not found in realm "myapp"',
    });
  });

  it('maps a service account without Admin API permissions to 502', async () => {
    stubFetch([TOKEN, { status: 403, body: {} }]);
    await expect(getUser('alice')).rejects.toMatchObject({
      status: 502,
      code: 'keycloak_upstream_error',
    });
  });

  it('drops the cached token and retries once after a 401', async () => {
    const fresh = {
      status: 200,
      body: { access_token: 'fresh', expires_in: 300 },
    };
    const { mock, calls } = stubFetch([
      TOKEN,
      { status: 401, body: {} },
      fresh,
      { status: 200, body: { id: 'alice' } },
    ]);
    const user = await getUser('alice');
    expect(user.id).toBe('alice');
    expect(mock).toHaveBeenCalledTimes(4);
    expect(calls[1].init.headers).toEqual({
      Authorization: 'Bearer svc-token',
    });
    expect(calls[3].init.headers).toEqual({ Authorization: 'Bearer fresh' });
  });

  it('reads client roles by the client UUID (§8.13)', async () => {
    const { calls } = stubFetch([TOKEN, { status: 200, body: [] }]);
    await fetchClientRoleMappings('alice', 'client-uuid');
    expect(calls[1].url).toBe(
      `${config.keycloakUrl}/admin/realms/myapp/users/alice/role-mappings/clients/client-uuid`,
    );
  });
});

describe('fetchUserProfile (§8.13)', () => {
  it('reads roles, groups and attributes from their dedicated endpoints', async () => {
    const { mock, calls } = stubFetch([
      TOKEN,
      { status: 200, body: { id: 'alice', username: 'alice', enabled: true } },
      {
        status: 200,
        body: [
          { id: 'r1', name: 'user', composite: false },
          { id: 'r2', name: 'admin', composite: false },
        ],
      },
      {
        status: 200,
        body: [{ id: 'users', name: 'MyApp users', path: '/MyApp users' }],
      },
      { status: 200, body: { department: ['Finance'] } },
    ]);
    const profile = await fetchUserProfile('alice');
    expect(profile.realmRoles).toEqual(['user', 'admin']);
    expect(profile.groupMembers).toEqual([
      { id: 'users', name: 'MyApp users', path: '/MyApp users' },
    ]);
    expect(profile.attributes).toEqual({ department: ['Finance'] });
    // Every request addresses the same realm, one endpoint per piece of data.
    expect(mock).toHaveBeenCalledTimes(5);
    const paths = calls.slice(1).map((call) => call.url.split('/admin/')[1]);
    expect(paths).toEqual([
      'realms/myapp/users/alice',
      'realms/myapp/users/alice/role-mappings/realm',
      'realms/myapp/users/alice/groups',
      'realms/myapp/users/alice/unmanagedAttributes',
    ]);
  });

  it('reports a missing user with the 404 contract', async () => {
    stubFetch([
      TOKEN,
      { status: 404, body: {} },
      { status: 404, body: {} },
      { status: 404, body: {} },
      { status: 404, body: {} },
    ]);
    await expect(fetchUserProfile('ghost')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
      message: 'User "ghost" not found in realm "myapp"',
    });
  });
});

describe('toUserProfile', () => {
  it('fills roles, groups and attributes from the assembled profile', async () => {
    stubFetch([
      TOKEN,
      { status: 200, body: { id: 'bob', username: 'bob', firstName: 'Bob' } },
      { status: 200, body: [{ id: 'r1', name: 'user' }] },
      { status: 200, body: [{ id: 'users', name: 'MyApp users' }] },
      { status: 200, body: { department: ['Operations'] } },
    ]);
    const profile = await fetchUserProfile('bob');
    const view = toUserProfile(profile);
    expect(view.roles).toEqual(['user']);
    expect(view.groups).toEqual([{ id: 'users', name: 'MyApp users' }]);
    expect(view.attributes).toEqual({ department: ['Operations'] });
    // The Admin API has no last-login field for a single user, so it stays null.
    expect(view.lastLogin).toBeNull();
    expect(view.createdAt).toBeNull();
  });
});

describe('listGroups', () => {
  it('calls the Groups resource of the realm', async () => {
    const { calls } = stubFetch([TOKEN, { status: 200, body: [] }]);
    await listGroups();
    expect(calls[1].url).toBe(
      `${config.keycloakUrl}/admin/realms/myapp/groups?briefRepresentation=true`,
    );
  });
});
