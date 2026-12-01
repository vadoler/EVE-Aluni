import type { PostgresDatabase, SqlExecutor } from "../persistence/database.ts";
import { PersistenceError } from "../persistence/errors.ts";
import type { ApprovalRecord, ApprovalRepository } from "./contracts.ts";

type ApprovalRow = { approval_id: string; principal_id: string; tenant_id: string; agent_id: string; tool_id: string; tool_version: string; action: string; arguments_hash: string; risk_level: "high" | "critical"; created_at: Date | string; expires_at: Date | string; state: ApprovalRecord["state"]; approver_id: string | null; decided_at: Date | string | null; nonce_hash: string | null; decision_audited: boolean };
function iso(value: Date | string | null): string | null { if (value === null) return null; const date = value instanceof Date ? value : new Date(value); if (!Number.isFinite(date.getTime())) throw new PersistenceError("QUERY_FAILED", "Approval record is invalid."); return date.toISOString(); }
function mapRow(row: ApprovalRow): ApprovalRecord {
  const createdAt = iso(row.created_at); const expiresAt = iso(row.expires_at); const decidedAt = iso(row.decided_at);
  if (!createdAt || !expiresAt) throw new PersistenceError("QUERY_FAILED", "Approval record is invalid.");
  return Object.freeze({ approvalId: row.approval_id, principalId: row.principal_id, tenantId: row.tenant_id, agentId: row.agent_id, toolId: row.tool_id, toolVersion: row.tool_version, action: row.action, argumentsHash: row.arguments_hash, riskLevel: row.risk_level, createdAt, expiresAt, state: row.state, approverId: row.approver_id, decidedAt, nonceHash: row.nonce_hash, decisionAudited: row.decision_audited });
}

/** Atomic conditional updates provide single-use decision and consumption under concurrency. */
export class PostgresApprovalRepository implements ApprovalRepository {
  readonly #database: Pick<PostgresDatabase, "query" | "transaction">;
  constructor(database: Pick<PostgresDatabase, "query" | "transaction">) { this.#database = database; }
  async create(record: ApprovalRecord): Promise<void> {
    try { await this.#database.query("INSERT INTO jarvis.approval_requests (approval_id, principal_id, tenant_id, agent_id, tool_id, tool_version, action, arguments_hash, risk_level, created_at, expires_at, state, approver_id, decided_at, nonce_hash, decision_audited) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)", [record.approvalId, record.principalId, record.tenantId, record.agentId, record.toolId, record.toolVersion, record.action, record.argumentsHash, record.riskLevel, record.createdAt, record.expiresAt, record.state, record.approverId, record.decidedAt, record.nonceHash, record.decisionAudited]); }
    catch { throw new PersistenceError("QUERY_FAILED", "Approval request could not be persisted."); }
  }
  async findById(approvalId: string, tenantId: string): Promise<ApprovalRecord | null> {
    try { const r = await this.#database.query<ApprovalRow>("SELECT * FROM jarvis.approval_requests WHERE approval_id=$1 AND tenant_id=$2 LIMIT 1", [approvalId, tenantId]); return r.rows[0] ? mapRow(r.rows[0]) : null; }
    catch { throw new PersistenceError("QUERY_FAILED", "Approval request could not be resolved."); }
  }
  async decide(input: Parameters<ApprovalRepository["decide"]>[0]): Promise<ApprovalRecord | null> {
    try { const r = await this.#database.query<ApprovalRow>("UPDATE jarvis.approval_requests SET state=$1, approver_id=$2, decided_at=$3, nonce_hash=NULL, decision_audited=FALSE WHERE approval_id=$4 AND tenant_id=$5 AND state='pending' AND nonce_hash=$6 AND expires_at>$3 RETURNING *", [input.decision, input.approverId, input.decidedAt, input.approvalId, input.tenantId, input.nonceHash]); return r.rows[0] ? mapRow(r.rows[0]) : null; }
    catch { throw new PersistenceError("QUERY_FAILED", "Approval decision could not be persisted."); }
  }
  async markDecisionAudited(input: Parameters<ApprovalRepository["markDecisionAudited"]>[0]): Promise<boolean> {
    try { const r = await this.#database.query("UPDATE jarvis.approval_requests SET decision_audited=TRUE WHERE approval_id=$1 AND tenant_id=$2 AND state='approved' AND decision_audited=FALSE", [input.approvalId, input.tenantId]); return r.rowCount === 1; }
    catch { throw new PersistenceError("QUERY_FAILED", "Approval audit confirmation failed."); }
  }
  async expire(input: Parameters<ApprovalRepository["expire"]>[0]): Promise<ApprovalRecord | null> {
    try { const r = await this.#database.query<ApprovalRow>("UPDATE jarvis.approval_requests SET state='expired', nonce_hash=NULL WHERE approval_id=$1 AND tenant_id=$2 AND state IN ('pending','approved') AND expires_at<=$3 RETURNING *", [input.approvalId, input.tenantId, input.now]); return r.rows[0] ? mapRow(r.rows[0]) : null; }
    catch { throw new PersistenceError("QUERY_FAILED", "Approval expiration could not be persisted."); }
  }
  async consume(input: Parameters<ApprovalRepository["consume"]>[0]): Promise<ApprovalRecord | null> {
    const i = input.identity;
    try { return await this.#database.transaction(async (tx: SqlExecutor) => {
      const r = await tx.query<ApprovalRow>("UPDATE jarvis.approval_requests SET state='consumed' WHERE approval_id=$1 AND tenant_id=$2 AND principal_id=$3 AND agent_id=$4 AND tool_id=$5 AND tool_version=$6 AND action=$7 AND arguments_hash=$8 AND state='approved' AND decision_audited=TRUE AND expires_at>$9 RETURNING *", [input.approvalId, i.tenant.tenantId, i.principal.principalId, i.agent.agentId, input.toolId, input.toolVersion, input.action, input.argumentsHash, input.now]);
      return r.rows[0] ? mapRow(r.rows[0]) : null;
    }); } catch { throw new PersistenceError("TRANSACTION_FAILED", "Approval consumption failed."); }
  }
}
