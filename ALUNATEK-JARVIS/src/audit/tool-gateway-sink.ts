import type { ToolAuditRecord } from "../tools/contracts.ts";
import type { SecurityAuditService } from "./service.ts";

/** Maps safe Gateway lifecycle records into the durable audit service. */
export function createToolGatewayAuditSink(audit: SecurityAuditService): (record: ToolAuditRecord) => Promise<void> {
  return async (record) => {
    const eventType = record.outcome === "completed" ? "execution" : record.outcome === "failed" ? "execution_failed" : "authorization";
    const outcome = record.outcome === "authorized" ? "allowed" : record.outcome === "denied" ? "denied" : record.outcome;
    await audit.record({ correlationId: record.correlationId ?? "missing-correlation",
      type: eventType, identity: record.identity, toolId: record.toolId, toolVersion: record.version,
      action: "tool.execute:" + record.permission, outcome, reasonCode: record.reasonCode,
      riskLevel: record.riskLevel, approvalId: record.approvalId, metadata: { authorizationReason: record.reasonCode,
        toolOutcome: record.outcome } });
  };
}
