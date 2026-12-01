import assert from "node:assert/strict";
import test from "node:test";
import { resolveIdentityContext } from "../../src/identity/resolve.ts";
import {
  AuthorizationEngine,
  type AuthorizationPolicy,
  type AuthorizationRequest,
  type AuthorizationRule,
  type Permission,
} from "../../src/authorization/index.ts";

const identity = resolveIdentityContext({
  principal: { principalId: "user-42", kind: "human", issuer: "test-issuer" },
  tenant: { tenantId: "tenant-7" },
  agent: { agentId: "alunatek-jarvis", version: "0.1.0" },
  session: { sessionId: "session-9", tenantId: "tenant-7", agentId: "alunatek-jarvis" },
});

const allowRule: AuthorizationRule = {
  policyId: "policy-status-read-tenant",
  effect: "allow" as const,
  permission: "status:read" as const,
  conditions: {
    principalIds: ["user-42"],
    principalKinds: ["human"],
    agentIds: ["alunatek-jarvis"],
    tenantIds: ["tenant-7"],
    resourceTypes: ["status"],
    actions: ["read"],
    classifications: ["internal"],
    scopes: ["tenant:tenant-7"],
  },
};

function makePolicy(overrides: Partial<AuthorizationPolicy> = {}): AuthorizationPolicy {
  return {
    rolePermissions: {
      analyst: ["status:read", "analytics:read"],
      support: ["support:respond"],
      operator: ["status:read", "analytics:read", "support:respond", "agent:execute"],
      developer: ["status:read", "agent:execute"],
    },
    principalRoles: { "user-42": ["analyst"] },
    agentPermissionCeilings: { "alunatek-jarvis": ["status:read", "analytics:read"] },
    rules: [allowRule],
    ...overrides,
  };
}

function makeRequest(overrides: Partial<AuthorizationRequest> = {}): AuthorizationRequest {
  return {
    identity,
    permission: "status:read",
    action: "read",
    resource: {
      resourceId: "status-main",
      resourceType: "status",
      tenantId: "tenant-7",
      classification: "internal",
      scope: "tenant:tenant-7",
    },
    ...overrides,
  };
}

function expectDeny(
  request: AuthorizationRequest,
  policy: AuthorizationPolicy,
  reasonCode: string,
): void {
  const decision = new AuthorizationEngine(policy).evaluate(request);
  assert.equal(decision.effect, "deny");
  assert.equal(decision.reasonCode, reasonCode);
}

test("allows an explicitly permitted action after RBAC and ABAC checks", () => {
  const decision = new AuthorizationEngine(makePolicy()).evaluate(makeRequest());
  assert.equal(decision.effect, "allow");
  assert.equal(decision.reasonCode, "ALLOW_POLICY_MATCH");
  assert.equal(decision.policyId, "policy-status-read-tenant");
});

test("an explicit matching deny policy wins", () => {
  const denyRule = { ...allowRule, policyId: "policy-status-deny", effect: "deny" as const };
  expectDeny(makeRequest(), makePolicy({ rules: [allowRule, denyRule] }), "DENY_POLICY_MATCH");
});

test("unknown assigned role denies", () => {
  const policy = {
    ...makePolicy(),
    principalRoles: { "user-42": ["superuser"] },
  } as unknown as AuthorizationPolicy;
  expectDeny(makeRequest(), policy, "ROLE_UNKNOWN");
});

test("unknown requested permission denies", () => {
  const request = { ...makeRequest(), permission: "system:root" } as unknown as AuthorizationRequest;
  expectDeny(request, makePolicy(), "PERMISSION_UNKNOWN");
});

test("absent or fabricated context denies", () => {
  const absent = { ...makeRequest(), identity: undefined } as unknown as AuthorizationRequest;
  expectDeny(absent, makePolicy(), "CONTEXT_INVALID");
  const fabricated = { ...identity } as typeof identity;
  expectDeny(
    { ...makeRequest(), identity: fabricated },
    makePolicy(),
    "CONTEXT_INVALID",
  );
});

test("resource tenant mismatch denies", () => {
  expectDeny(
    makeRequest({ resource: { ...makeRequest().resource, tenantId: "tenant-other" } }),
    makePolicy(),
    "TENANT_MISMATCH",
  );
});

test("resource outside the policy scope denies", () => {
  expectDeny(
    makeRequest({ resource: { ...makeRequest().resource, scope: "tenant:other" } }),
    makePolicy(),
    "RESOURCE_SCOPE_MISMATCH",
  );
});

test("agent permission ceiling prevents privilege escalation", () => {
  const request = makeRequest({ permission: "agent:execute" as Permission, action: "execute" });
  const policy = makePolicy({
    rolePermissions: { ...makePolicy().rolePermissions, analyst: ["status:read", "agent:execute"] },
    agentPermissionCeilings: { "alunatek-jarvis": ["status:read"] },
    rules: [{
      ...allowRule,
      permission: "agent:execute",
      conditions: { ...allowRule.conditions, actions: ["execute"] },
    }],
  });
  expectDeny(request, policy, "AGENT_PERMISSION_MISSING");
});

test("principal without the permission is denied even if the agent ceiling includes it", () => {
  const request = makeRequest({ permission: "analytics:read" });
  const policy = makePolicy({
    rolePermissions: { ...makePolicy().rolePermissions, analyst: ["status:read"] },
    agentPermissionCeilings: { "alunatek-jarvis": ["status:read", "analytics:read"] },
    rules: [{
      ...allowRule,
      permission: "analytics:read",
      conditions: { ...allowRule.conditions, resourceTypes: ["analytics"] },
    }],
  });
  expectDeny(request, policy, "PRINCIPAL_PERMISSION_MISSING");
});

test("unmet ABAC classification condition denies", () => {
  expectDeny(
    makeRequest({ resource: { ...makeRequest().resource, classification: "confidential" } }),
    makePolicy(),
    "NO_APPLICABLE_POLICY",
  );
});

test("policy evaluation error fails closed", () => {
  const invalidPolicy = { ...makePolicy(), rules: null } as unknown as AuthorizationPolicy;
  expectDeny(makeRequest(), invalidPolicy, "EVALUATION_ERROR");
});

test("the same authorization input produces a deterministic decision", () => {
  const engine = new AuthorizationEngine(makePolicy());
  assert.deepEqual(engine.evaluate(makeRequest()), engine.evaluate(makeRequest()));
});