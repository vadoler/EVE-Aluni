import type { ResolvedIdentityContext } from "../identity/contracts.ts";

export type Role = "operator" | "analyst" | "support" | "developer";
export type Permission =
  | "status:read"
  | "analytics:read"
  | "support:respond"
  | "agent:execute"
  | "knowledge:search"
  | "memory:search";
export type AuthorizationAction = "read" | "write" | "execute" | "delete" | "respond";
export type ResourceClassification = "public" | "internal" | "confidential" | "restricted";

export type ResourceAttributes = Readonly<{
  resourceId: string;
  resourceType: string;
  tenantId: string;
  classification: ResourceClassification;
  scope: string;
}>;

export type AuthorizationConditions = Readonly<{
  principalIds: readonly string[];
  principalKinds: readonly ("human" | "service")[];
  agentIds: readonly string[];
  tenantIds: readonly string[];
  resourceTypes: readonly string[];
  actions: readonly AuthorizationAction[];
  classifications: readonly ResourceClassification[];
  scopes: readonly string[];
}>;

export type AuthorizationRule = Readonly<{
  policyId: string;
  effect: "allow" | "deny";
  permission: Permission;
  conditions: AuthorizationConditions;
}>;

/** Static, trusted policy configuration. Role assignments are keyed by principal ID. */
export type AuthorizationPolicy = Readonly<{
  rolePermissions: Readonly<Partial<Record<Role, readonly Permission[]>>>;
  principalRoles: Readonly<Record<string, readonly Role[]>>;
  agentPermissionCeilings: Readonly<Record<string, readonly Permission[]>>;
  rules: readonly AuthorizationRule[];
}>;

export type AuthorizationRequest = Readonly<{
  identity: ResolvedIdentityContext;
  permission: Permission;
  action: AuthorizationAction;
  resource: ResourceAttributes;
}>;

export type AuthorizationReasonCode =
  | "ALLOW_POLICY_MATCH"
  | "DENY_POLICY_MATCH"
  | "CONTEXT_INVALID"
  | "REQUEST_INVALID"
  | "PERMISSION_UNKNOWN"
  | "ROLE_ASSIGNMENT_MISSING"
  | "ROLE_UNKNOWN"
  | "PRINCIPAL_PERMISSION_MISSING"
  | "AGENT_PERMISSION_MISSING"
  | "TENANT_MISMATCH"
  | "RESOURCE_SCOPE_MISMATCH"
  | "NO_APPLICABLE_POLICY"
  | "EVALUATION_ERROR";

export type AuthorizationDecision = Readonly<{
  effect: "allow" | "deny";
  reasonCode: AuthorizationReasonCode;
  permission: string;
  policyId: string | null;
  diagnostics: Readonly<{ checks: readonly string[] }>;
}>;
