import { defineEvalConfig } from "eve/evals";
import { createSyntheticDevContext } from "../tests/support/synthetic-dev-context.ts";

const keys = ["JARVIS_EVAL_MODE", "JARVIS_ENVIRONMENT", "JARVIS_EVAL_CONTEXT_INPUT", "JARVIS_EVAL_AUTH_POLICY"] as const;
type PriorEnvironment = Readonly<Partial<Record<(typeof keys)[number], string>>>;

export default defineEvalConfig<PriorEnvironment>({
  setup() {
    const prior: Partial<Record<(typeof keys)[number], string>> = {};
    for (const key of keys) {
      const value = process.env[key];
      if (value !== undefined) prior[key] = value;
    }

    const identity = createSyntheticDevContext();
    const policy = {
      rolePermissions: { operator: ["status:read"] },
      principalRoles: { [identity.principal.principalId]: ["operator"] },
      agentPermissionCeilings: { [identity.agent.agentId]: ["status:read"] },
      rules: [{
        policyId: "eval-system-status-read",
        effect: "allow",
        permission: "status:read",
        conditions: {
          principalIds: [identity.principal.principalId],
          principalKinds: [identity.principal.kind],
          agentIds: [identity.agent.agentId],
          tenantIds: [identity.tenant.tenantId],
          resourceTypes: ["system-status"],
          actions: ["read"],
          classifications: ["internal"],
          scopes: ["tenant:" + identity.tenant.tenantId],
        },
      }],
    };

    process.env.JARVIS_EVAL_MODE = "1";
    process.env.JARVIS_ENVIRONMENT = "test";
    process.env.JARVIS_EVAL_CONTEXT_INPUT = JSON.stringify(identity);
    process.env.JARVIS_EVAL_AUTH_POLICY = JSON.stringify(policy);
    return prior;
  },
  teardown(prior) {
    for (const key of keys) {
      const value = prior?.[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  },
});