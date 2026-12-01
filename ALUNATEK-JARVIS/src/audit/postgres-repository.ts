import type { SqlExecutor } from "../persistence/database.ts";
import { PersistenceError } from "../persistence/errors.ts";
import type { AuditEvent, AuditEventRepository } from "./contracts.ts";

/** Append-only at the service API: there is deliberately no update/delete method. */
export class PostgresAuditEventRepository implements AuditEventRepository {
  readonly #database: Pick<SqlExecutor, "query">;
  constructor(database: Pick<SqlExecutor, "query">) { this.#database = database; }
  async append(event: AuditEvent): Promise<void> {
    try {
      await this.#database.query(
        "INSERT INTO jarvis.audit_events (event_id, occurred_at, correlation_id, principal_id, tenant_id, agent_id, session_id, tool_id, tool_version, action, event_type, outcome, reason_code, risk_level, approval_id, metadata) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb)",
        [event.eventId, event.occurredAt, event.correlationId, event.principalId, event.tenantId,
          event.agentId, event.sessionId, event.toolId, event.toolVersion, event.action,
          event.eventType, event.outcome, event.reasonCode, event.riskLevel, event.approvalId,
          JSON.stringify(event.metadata)],
      );
    } catch { throw new PersistenceError("QUERY_FAILED", "Audit event append failed."); }
  }
}
