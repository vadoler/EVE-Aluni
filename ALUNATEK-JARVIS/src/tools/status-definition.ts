import { z } from "zod";
import { getPrototypeStatus } from "../status.ts";
import type { ToolRegistration } from "./contracts.ts";
const statusSchema = z.object({
  status: z.literal("JARVIS_FOUNDATION_OK"),
  scope: z.literal("isolated-local-foundation"),
}).strict();
export const systemStatusReadRegistration: ToolRegistration = Object.freeze({
  definition: Object.freeze({
    id: "system.status.read", version: "1.0.0", name: "System status read",
    description: "Return the fixed status of this isolated local foundation.",
    inputSchema: z.object({}).strict(), outputSchema: statusSchema,
    requiredPermission: "status:read", action: "read", resourceType: "system-status",
    resourceClassification: "internal",
    tenantBinding: Object.freeze({ source: "identity-context" as const }),
    scope: "tenant:self", riskClassification: "low", timeoutMs: 1000,
    auditRequired: true, idempotent: true, readOnly: true,
  }),
  async handler() { return getPrototypeStatus(); },
});