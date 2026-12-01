import { IdentityContextError, type ResolvedIdentityContext } from "./contracts.ts";

const resolvedContexts = new WeakSet<object>();
const authorityClaimNames = new Set([
  "principal", "principalid", "tenant", "tenantid", "permissions", "permission",
  "roles", "role", "authorization", "identity", "agentidentity", "agentid",
  "session", "sessionid", "issuer", "capabilities",
]);
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}
function containsAuthorityClaim(value: unknown, seen = new Set<object>()): boolean {
  if (Array.isArray(value)) {
    if (seen.has(value)) return false;
    seen.add(value);
    return value.some((entry) => containsAuthorityClaim(entry, seen));
  }
  if (!isRecord(value) || seen.has(value)) return false;
  seen.add(value);
  return Object.entries(value).some(([key, entry]) =>
    authorityClaimNames.has(key.toLowerCase()) || containsAuthorityClaim(entry, seen)
  );
}
/** Resolves trusted input and rejects authority claims from agent metadata. */
export function resolveIdentityContext(
  trustedInput: unknown,
  untrustedAgentMetadata?: unknown,
): ResolvedIdentityContext {
  if (untrustedAgentMetadata !== undefined && containsAuthorityClaim(untrustedAgentMetadata)) {
    throw new IdentityContextError(
      "untrusted_identity_claim",
      "Identity, tenant, session, role, permission, and capability claims from an agent are not trusted.",
    );
  }
  if (!isRecord(trustedInput)) {
    throw new IdentityContextError("principal_missing", "Trusted context is absent or invalid; a verified principal is required.");
  }
  const rawPrincipal = trustedInput.principal;
  if (rawPrincipal === null || rawPrincipal === undefined) {
    throw new IdentityContextError("principal_missing", "Trusted context has no principal.");
  }
  if (!isRecord(rawPrincipal) || !isNonEmptyString(rawPrincipal.principalId) ||
      (rawPrincipal.kind !== "human" && rawPrincipal.kind !== "service") ||
      !isNonEmptyString(rawPrincipal.issuer)) {
    throw new IdentityContextError("principal_missing", "Trusted principal is invalid.");
  }
  const rawTenant = trustedInput.tenant;
  if (rawTenant === null || rawTenant === undefined) {
    throw new IdentityContextError("tenant_missing", "Trusted context has no tenant.");
  }
  if (!isRecord(rawTenant) || !isNonEmptyString(rawTenant.tenantId)) {
    throw new IdentityContextError("tenant_missing", "Trusted tenant context is invalid.");
  }
  const rawAgent = trustedInput.agent;
  if (!isRecord(rawAgent) || !isNonEmptyString(rawAgent.agentId) ||
      !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(rawAgent.agentId) ||
      !isNonEmptyString(rawAgent.version)) {
    throw new IdentityContextError("agent_identity_invalid", "Agent identity must include a valid stable agent ID and version.");
  }
  const rawSession = trustedInput.session;
  if (!isRecord(rawSession) || !isNonEmptyString(rawSession.sessionId) ||
      !isNonEmptyString(rawSession.tenantId) || !isNonEmptyString(rawSession.agentId)) {
    throw new IdentityContextError("session_context_invalid", "Session context must include a session ID bound to a tenant and agent.");
  }
  if (rawSession.tenantId !== rawTenant.tenantId || rawSession.agentId !== rawAgent.agentId) {
    throw new IdentityContextError("context_inconsistent", "Session tenant and agent bindings must match the trusted context.");
  }
  const context = Object.freeze({
    principal: Object.freeze({
      principalId: rawPrincipal.principalId,
      kind: rawPrincipal.kind,
      issuer: rawPrincipal.issuer,
    }),
    tenant: Object.freeze({ tenantId: rawTenant.tenantId }),
    agent: Object.freeze({ agentId: rawAgent.agentId, version: rawAgent.version }),
    session: Object.freeze({
      sessionId: rawSession.sessionId,
      tenantId: rawSession.tenantId,
      agentId: rawSession.agentId,
    }),
  });
  resolvedContexts.add(context);
  return context as unknown as ResolvedIdentityContext;
}
/** Passes validated context explicitly and rejects fabricated objects. */
export function propagateIdentityContext<T>(
  context: ResolvedIdentityContext,
  operation: (context: ResolvedIdentityContext) => T,
): T {
  if (typeof context !== "object" || context === null || !resolvedContexts.has(context)) {
    throw new IdentityContextError("context_not_resolved", "Only a context produced by the trusted resolver can be propagated.");
  }
  return operation(context);
}