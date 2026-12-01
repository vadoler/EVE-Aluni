export type Principal = Readonly<{
  principalId: string;
  kind: "human" | "service";
  issuer: string;
}>;
export type TenantContext = Readonly<{ tenantId: string }>;
export type AgentIdentity = Readonly<{ agentId: string; version: string }>;
export type SessionContext = Readonly<{ sessionId: string; tenantId: string; agentId: string }>;
/** Data supplied by a trusted server-side identity/session boundary. */
export type TrustedContextInput = Readonly<{
  principal: Principal | null;
  tenant: TenantContext | null;
  agent: AgentIdentity;
  session: SessionContext;
}>;
declare const resolvedContextBrand: unique symbol;
export type ResolvedIdentityContext = Readonly<{
  principal: Principal;
  tenant: TenantContext;
  agent: AgentIdentity;
  session: SessionContext;
  readonly [resolvedContextBrand]: true;
}>;
export type IdentityContextErrorCode =
  | "principal_missing" | "tenant_missing" | "agent_identity_invalid"
  | "session_context_invalid" | "context_inconsistent"
  | "untrusted_identity_claim" | "context_not_resolved";
export class IdentityContextError extends Error {
  public readonly code: IdentityContextErrorCode;

  constructor(code: IdentityContextErrorCode, message: string) {
    super(message);
    this.name = "IdentityContextError";
    this.code = code;
  }
}