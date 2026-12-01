import assert from "node:assert/strict";
import test from "node:test";
import { IdentityContextError, type TrustedContextInput } from "../../src/identity/contracts.ts";
import { propagateIdentityContext, resolveIdentityContext } from "../../src/identity/resolve.ts";
import { createSyntheticDevContext } from "../support/synthetic-dev-context.ts";

const validInput: TrustedContextInput = {
  principal: { principalId: "user-42", kind: "human", issuer: "local-test-issuer" },
  tenant: { tenantId: "tenant-7" },
  agent: { agentId: "alunatek-jarvis", version: "0.1.0" },
  session: { sessionId: "session-9", tenantId: "tenant-7", agentId: "alunatek-jarvis" },
};
function expectContextError(code: IdentityContextError["code"], action: () => unknown) {
  assert.throws(action, (error: unknown) =>
    error instanceof IdentityContextError && error.code === code
  );
}
test("resolves valid trusted context and propagates it explicitly", () => {
  const context = resolveIdentityContext(validInput);
  assert.equal(context.principal.principalId, "user-42");
  assert.equal(context.tenant.tenantId, "tenant-7");
  assert.equal(Object.isFrozen(context), true);
  assert.equal(Object.isFrozen(context.session), true);
  assert.equal(propagateIdentityContext(context, (value) => value), context);
});
test("fails closed when principal is absent", () => {
  expectContextError("principal_missing", () => resolveIdentityContext({ ...validInput, principal: null }));
});
test("fails closed when tenant is absent", () => {
  expectContextError("tenant_missing", () => resolveIdentityContext({ ...validInput, tenant: null }));
});
test("rejects invalid agent identity", () => {
  expectContextError("agent_identity_invalid", () =>
    resolveIdentityContext({ ...validInput, agent: { ...validInput.agent, agentId: "Bad Agent" } })
  );
});
test("rejects invalid session context", () => {
  expectContextError("session_context_invalid", () =>
    resolveIdentityContext({ ...validInput, session: { ...validInput.session, sessionId: " " } })
  );
});
test("rejects inconsistent session tenant binding", () => {
  expectContextError("context_inconsistent", () =>
    resolveIdentityContext({ ...validInput, session: { ...validInput.session, tenantId: "tenant-other" } })
  );
});
test("rejects agent-provided tenant and permission claims", () => {
  expectContextError("untrusted_identity_claim", () =>
    resolveIdentityContext(validInput, { output: { tenantId: "tenant-attacker", permissions: ["admin"] } })
  );
});
test("synthetic development principal is unavailable in production", () => {
  const oldNodeEnv = process.env.NODE_ENV;
  const oldJarvisEnv = process.env.JARVIS_ENVIRONMENT;
  const oldVercelEnv = process.env.VERCEL_ENV;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.JARVIS_ENVIRONMENT;
    delete process.env.VERCEL_ENV;
    assert.throws(() => createSyntheticDevContext(), /disabled in production/);
  } finally {
    if (oldNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldNodeEnv;
    if (oldJarvisEnv === undefined) delete process.env.JARVIS_ENVIRONMENT;
    else process.env.JARVIS_ENVIRONMENT = oldJarvisEnv;
    if (oldVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = oldVercelEnv;
  }
});
test("synthetic context fixture resolves for local test/eval use", () => {
  const context = createSyntheticDevContext();
  assert.equal(context.principal.principalId, "synthetic-dev-principal");
  assert.equal(context.tenant.tenantId, "synthetic-dev-tenant");
});
test("rejects fabricated context during propagation", () => {
  expectContextError("context_not_resolved", () =>
    propagateIdentityContext({ ...resolveIdentityContext(validInput) } as never, (context) => context)
  );
});