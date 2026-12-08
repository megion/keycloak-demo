/**
 * Barrel of the generated Keycloak Admin REST API client.
 *
 * The generator's own index.ts/apis/index.ts are listed in .openapi-generator-ignore
 * (see openapitools.json) because they re-export apis/RealmsAdminApi.ts, the one API file
 * the Keycloak spec makes uncompilable (openapi/README.md). This barrel is the hand-written
 * replacement: it exports the runtime, every model and every API class that was generated.
 */
export * from './runtime';
export * from './models/index';
export * from './apis/AttackDetectionApi';
export * from './apis/AuthenticationManagementApi';
export * from './apis/ClientAttributeCertificateApi';
export * from './apis/ClientInitialAccessApi';
export * from './apis/ClientRegistrationPolicyApi';
export * from './apis/ClientRoleMappingsApi';
export * from './apis/ClientScopesApi';
export * from './apis/ClientsApi';
export * from './apis/ComponentApi';
export * from './apis/DefaultApi';
export * from './apis/GroupsApi';
export * from './apis/IdentityProvidersApi';
export * from './apis/KeyApi';
export * from './apis/OrganizationsApi';
export * from './apis/ProtocolMappersApi';
export * from './apis/RoleMapperApi';
export * from './apis/RolesApi';
export * from './apis/RolesByIDApi';
export * from './apis/ScopeMappingsApi';
export * from './apis/UsersApi';
