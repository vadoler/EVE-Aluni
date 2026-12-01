import { propagateIdentityContext } from "../identity/resolve.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import {
  type AuthorizationConditions,
  type AuthorizationDecision,
  type AuthorizationPolicy,
  type AuthorizationReasonCode,
  type AuthorizationRequest,
  type AuthorizationRule,
  type Permission,
  type Role,
} from "./contracts.ts";

const permissions = new Set<Permission>([
  "status:read",
  "analytics:read",
  "support:respond",
  "agent:execute",
  "knowledge:search",
  "memory:search",
]);
const roles = new Set<Role>(["operator", "analyst", "support", "developer"]);
const actions = new Set(["read", "write", "execute", "delete", "respond"]);
const classifications = new Set(["public", "internal", "confidential", "restricted"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}
function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isNonEmptyString);
}
function deny(
  permission: string,
  reasonCode: AuthorizationReasonCode,
  checks: readonly string[],
  policyId: string | null = null,
): AuthorizationDecision {
  return Object.freeze({
    effect: "deny",
    reasonCode,
    permission,
    policyId,
    diagnostics: Object.freeze({ checks: Object.freeze([...checks]) }),
  });
}
function allow(
  permission: string,
  policyId: string,
  checks: readonly string[],
): AuthorizationDecision {
  return Object.freeze({
    effect: "allow",
    reasonCode: "ALLOW_POLICY_MATCH",
    permission,
    policyId,
    diagnostics: Object.freeze({ checks: Object.freeze([...checks]) }),
  });
}

function validatePolicy(policy: unknown): asserts policy is AuthorizationPolicy {
  if (!isRecord(policy) ||
      !isRecord(policy.rolePermissions) ||
      !isRecord(policy.principalRoles) ||
      !isRecord(policy.agentPermissionCeilings) ||
      !Array.isArray(policy.rules)) {
    throw new Error("Invalid authorization policy structure.");
  }
  for (const [role, assignedPermissions] of Object.entries(policy.rolePermissions)) {
    if (!roles.has(role as Role) || !isStringArray(assignedPermissions) ||
        assignedPermissions.some((permission) => !permissions.has(permission as Permission))) {
      throw new Error("Invalid role-permission policy.");
    }
  }
  for (const assignment of Object.values(policy.principalRoles)) {
    if (!isStringArray(assignment)) throw new Error("Invalid principal role assignment.");
  }
  for (const ceiling of Object.values(policy.agentPermissionCeilings)) {
    if (!isStringArray(ceiling) ||
        ceiling.some((permission) => !permissions.has(permission as Permission))) {
      throw new Error("Invalid agent permission ceiling.");
    }
  }
  for (const rule of policy.rules) {
    if (!isRecord(rule) ||
        !isNonEmptyString(rule.policyId) ||
        (rule.effect !== "allow" && rule.effect !== "deny") ||
        !permissions.has(rule.permission as Permission) ||
        !isRecord(rule.conditions)) {
      throw new Error("Invalid authorization rule.");
    }
    const conditionKeys: (keyof AuthorizationConditions)[] = [
      "principalIds", "principalKinds", "agentIds", "tenantIds",
      "resourceTypes", "actions", "classifications", "scopes",
    ];
    for (const key of conditionKeys) {
      if (!isStringArray(rule.conditions[key])) throw new Error("Invalid ABAC condition.");
    }
    const conditions = rule.conditions as unknown as AuthorizationConditions;
    if (conditions.principalKinds.some((item) => item !== "human" && item !== "service") ||
        conditions.actions.some((item) => !actions.has(item)) ||
        conditions.classifications.some((item) => !classifications.has(item))) {
      throw new Error("Unknown ABAC condition value.");
    }
  }
}

function validateRequest(request: unknown): request is AuthorizationRequest {
  if (!isRecord(request) || !isNonEmptyString(request.permission) ||
      !isNonEmptyString(request.action) || !isRecord(request.resource)) return false;
  const resource = request.resource;
  return isNonEmptyString(resource.resourceId) &&
    isNonEmptyString(resource.resourceType) &&
    isNonEmptyString(resource.tenantId) &&
    isNonEmptyString(resource.scope) &&
    isNonEmptyString(resource.classification);
}

function ruleMatches(
  rule: AuthorizationRule,
  identity: ResolvedIdentityContext,
  request: AuthorizationRequest,
): boolean {
  const c = rule.conditions;
  const resource = request.resource;
  return c.principalIds.includes(identity.principal.principalId) &&
    c.principalKinds.includes(identity.principal.kind) &&
    c.agentIds.includes(identity.agent.agentId) &&
    c.tenantIds.includes(identity.tenant.tenantId) &&
    c.resourceTypes.includes(resource.resourceType) &&
    c.actions.includes(request.action) &&
    c.classifications.includes(resource.classification) &&
    c.scopes.includes(resource.scope);
}

function ruleMatchesExceptScope(
  rule: AuthorizationRule,
  identity: ResolvedIdentityContext,
  request: AuthorizationRequest,
): boolean {
  const c = rule.conditions;
  const resource = request.resource;
  return c.principalIds.includes(identity.principal.principalId) &&
    c.principalKinds.includes(identity.principal.kind) &&
    c.agentIds.includes(identity.agent.agentId) &&
    c.tenantIds.includes(identity.tenant.tenantId) &&
    c.resourceTypes.includes(resource.resourceType) &&
    c.actions.includes(request.action) &&
    c.classifications.includes(resource.classification);
}

export class AuthorizationEngine {
  private readonly policy: AuthorizationPolicy;

  constructor(policy: AuthorizationPolicy) {
    this.policy = policy;
  }

  evaluate(request: AuthorizationRequest): AuthorizationDecision {
    let permission = "unknown";
    try {
      if (isRecord(request) && typeof request.permission === "string") {
        permission = request.permission;
      }
      if (!validateRequest(request)) {
        return deny(permission, "REQUEST_INVALID", ["request:invalid"]);
      }
      if (!permissions.has(request.permission as Permission)) {
        return deny(request.permission, "PERMISSION_UNKNOWN", ["permission:unknown"]);
      }
      if (!actions.has(request.action)) {
        return deny(request.permission, "REQUEST_INVALID", ["action:invalid"]);
      }
      if (!classifications.has(request.resource.classification)) {
        return deny(request.permission, "REQUEST_INVALID", ["resource:classification-invalid"]);
      }

      let identity: ResolvedIdentityContext;
      try {
        identity = propagateIdentityContext(request.identity, (trusted) => trusted);
      } catch {
        return deny(request.permission, "CONTEXT_INVALID", ["context:unverified"]);
      }

      validatePolicy(this.policy);
      const checks = ["context:verified", "request:validated"];
      if (request.resource.tenantId !== identity.tenant.tenantId) {
        return deny(request.permission, "TENANT_MISMATCH", [...checks, "tenant:mismatch"]);
      }
      checks.push("tenant:matched");

      const principalRoles = this.policy.principalRoles;
      if (!hasOwn(principalRoles, identity.principal.principalId)) {
        return deny(request.permission, "ROLE_ASSIGNMENT_MISSING", [...checks, "rbac:no-role-assignment"]);
      }
      const assignedRoles = principalRoles[identity.principal.principalId];
      if (!Array.isArray(assignedRoles) || assignedRoles.length === 0) {
        return deny(request.permission, "ROLE_ASSIGNMENT_MISSING", [...checks, "rbac:no-role-assignment"]);
      }
      for (const role of assignedRoles) {
        if (!roles.has(role as Role) || !hasOwn(this.policy.rolePermissions, role)) {
          return deny(request.permission, "ROLE_UNKNOWN", [...checks, "rbac:unknown-role"]);
        }
      }
      checks.push("rbac:roles-known");

      const principalPermissions = new Set(
        assignedRoles.flatMap((role) => this.policy.rolePermissions[role as Role] ?? []),
      );
      if (!principalPermissions.has(request.permission)) {
        return deny(request.permission, "PRINCIPAL_PERMISSION_MISSING", [...checks, "rbac:principal-permission-missing"]);
      }
      checks.push("rbac:principal-permission");

      const ceilings = this.policy.agentPermissionCeilings;
      if (!hasOwn(ceilings, identity.agent.agentId) ||
          !ceilings[identity.agent.agentId].includes(request.permission)) {
        return deny(request.permission, "AGENT_PERMISSION_MISSING", [...checks, "rbac:agent-ceiling"]);
      }
      checks.push("rbac:agent-ceiling");

      const matchingRules = this.policy.rules.filter((rule) =>
        rule.permission === request.permission && ruleMatches(rule, identity, request)
      );
      const denyRule = matchingRules.find((rule) => rule.effect === "deny");
      if (denyRule) {
        return deny(request.permission, "DENY_POLICY_MATCH", [...checks, "abac:explicit-deny"], denyRule.policyId);
      }
      const allowRule = matchingRules.find((rule) => rule.effect === "allow");
      if (allowRule) {
        checks.push("abac:conditions-matched");
        return allow(request.permission, allowRule.policyId, checks);
      }

      const scopeMismatch = this.policy.rules.some((rule) =>
        rule.permission === request.permission &&
        rule.effect === "allow" &&
        ruleMatchesExceptScope(rule, identity, request)
      );
      if (scopeMismatch) {
        return deny(request.permission, "RESOURCE_SCOPE_MISMATCH", [...checks, "abac:scope-mismatch"]);
      }
      return deny(request.permission, "NO_APPLICABLE_POLICY", [...checks, "abac:no-applicable-policy"]);
    } catch {
      return deny(permission, "EVALUATION_ERROR", ["evaluation:error"]);
    }
  }
}
