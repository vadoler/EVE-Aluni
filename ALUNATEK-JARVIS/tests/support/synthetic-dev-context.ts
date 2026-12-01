import { resolveIdentityContext } from "../../src/identity/resolve.ts";

const syntheticContextInput = Object.freeze({
  principal: Object.freeze({
    principalId: "synthetic-dev-principal",
    kind: "service" as const,
    issuer: "jarvis://tests-and-evals",
  }),
  tenant: Object.freeze({ tenantId: "synthetic-dev-tenant" }),
  agent: Object.freeze({ agentId: "alunatek-jarvis", version: "0.1.0" }),
  session: Object.freeze({
    sessionId: "synthetic-dev-session",
    tenantId: "synthetic-dev-tenant",
    agentId: "alunatek-jarvis",
  }),
});
export function createSyntheticDevContext() {
  if (process.env.NODE_ENV === "production" ||
      process.env.JARVIS_ENVIRONMENT === "production" ||
      process.env.VERCEL_ENV === "production") {
    throw new Error("Synthetic development identity is disabled in production.");
  }
  return resolveIdentityContext(syntheticContextInput);
}