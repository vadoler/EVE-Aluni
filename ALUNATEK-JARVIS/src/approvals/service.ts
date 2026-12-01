import { randomBytes, randomUUID } from "node:crypto";
import { propagateIdentityContext } from "../identity/resolve.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import type { ToolDefinition } from "../tools/contracts.ts";
import type { SecurityAuditService } from "../audit/service.ts";
import type { AuditEventInput } from "../audit/contracts.ts";
import { canonicalActionHash, hashApprovalNonce } from "./action-hash.ts";
import { ApprovalError, type ApprovalChallenge, type ApprovalDecision, type ApprovalRecord, type ApprovalRepository } from "./contracts.ts";

const DEFAULT_TTL_MS = 15 * 60 * 1000;
const MAX_TTL_MS = 60 * 60 * 1000;
function identity(context: ResolvedIdentityContext) {
  try { return propagateIdentityContext(context, (trusted) => trusted); }
  catch { throw new ApprovalError("INVALID_REQUEST", "A resolver-verified identity context is required."); }
}
function approvalAudit(type: AuditEventInput["type"], outcome: AuditEventInput["outcome"], record: ApprovalRecord, context: ResolvedIdentityContext, reasonCode: string): AuditEventInput {
  return { correlationId: record.approvalId, type, outcome, identity: context, toolId: record.toolId,
    toolVersion: record.toolVersion, action: record.action, riskLevel: record.riskLevel,
    approvalId: record.approvalId, reasonCode, metadata: { approvalState: record.state } };
}

export class ApprovalService {
  readonly #repository: ApprovalRepository;
  readonly #audit: SecurityAuditService;
  readonly #clock: () => Date;
  readonly #id: () => string;
  readonly #nonce: () => string;
  readonly #authorizeApprover: (identity: ResolvedIdentityContext) => boolean;
  constructor(repository: ApprovalRepository, audit: SecurityAuditService, options: { clock?: () => Date; id?: () => string; nonce?: () => string; authorizeApprover?: (identity: ResolvedIdentityContext) => boolean } = {}) {
    this.#repository = repository; this.#audit = audit; this.#clock = options.clock ?? (() => new Date());
    this.#id = options.id ?? randomUUID; this.#nonce = options.nonce ?? (() => randomBytes(32).toString("base64url"));
    this.#authorizeApprover = options.authorizeApprover ?? (() => false);
  }

  async request(input: { identity: ResolvedIdentityContext; definition: ToolDefinition; arguments: unknown; ttlMs?: number }): Promise<ApprovalChallenge> {
    const trusted = identity(input.identity); const definition = input.definition;
    if ((definition.riskClassification !== "high" && definition.riskClassification !== "critical") || definition.readOnly !== true ||
        !Number.isInteger(input.ttlMs ?? DEFAULT_TTL_MS) || (input.ttlMs ?? DEFAULT_TTL_MS) < 1 || (input.ttlMs ?? DEFAULT_TTL_MS) > MAX_TTL_MS) {
      throw new ApprovalError("INVALID_REQUEST", "Approval request is invalid or outside the configured risk and expiry limits.");
    }
    const createdAt = this.#clock(); const expiresAt = new Date(createdAt.getTime() + (input.ttlMs ?? DEFAULT_TTL_MS));
    const nonce = this.#nonce(); const approvalId = this.#id();
    const record: ApprovalRecord = Object.freeze({ approvalId, principalId: trusted.principal.principalId,
      tenantId: trusted.tenant.tenantId, agentId: trusted.agent.agentId, toolId: definition.id,
      toolVersion: definition.version, action: definition.action,
      argumentsHash: canonicalActionHash({ toolId: definition.id, version: definition.version, action: definition.action, arguments: input.arguments }),
      riskLevel: definition.riskClassification, createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString(),
      state: "pending", approverId: null, decidedAt: null, nonceHash: hashApprovalNonce(nonce), decisionAudited: false });
    try { await this.#repository.create(record); }
    catch { throw new ApprovalError("PERSISTENCE_UNAVAILABLE", "Approval request could not be persisted."); }
    await this.#audit.record(approvalAudit("approval_requested", "pending", record, trusted, "APPROVAL_REQUESTED"));
    // The nonce is returned only to a trusted host approval channel; never expose it to an agent/tool schema.
    return Object.freeze({ approval: record, nonce });
  }

  async decide(input: { approvalId: string; nonce: string; approver: ResolvedIdentityContext; decision: ApprovalDecision }): Promise<ApprovalRecord> {
    const trusted = identity(input.approver);
    let approval: ApprovalRecord | null;
    try { approval = await this.#repository.findById(input.approvalId, trusted.tenant.tenantId); }
    catch { throw new ApprovalError("PERSISTENCE_UNAVAILABLE", "Approval request could not be loaded."); }
    if (!approval) throw new ApprovalError("INVALID_STATE", "Approval request does not exist in this tenant.");
    if (trusted.principal.kind !== "human") throw new ApprovalError("APPROVER_NOT_ALLOWED", "Only a trusted human principal may decide an approval.");
    if (trusted.principal.principalId === approval.principalId) {
      throw new ApprovalError("SELF_APPROVAL", "The requesting principal or agent cannot approve its own action.");
    }
    let authorized = false;
    try { authorized = this.#authorizeApprover(trusted); } catch { /* deny by default */ }
    if (!authorized) throw new ApprovalError("APPROVER_NOT_ALLOWED", "Approver is not authorized to decide approvals.");
    if (approval.state !== "pending" || !approval.nonceHash) throw new ApprovalError("INVALID_STATE", "Approval is not pending.");
    const now = this.#clock();
    if (now.getTime() >= Date.parse(approval.expiresAt)) {
      await this.#repository.expire({ approvalId: approval.approvalId, tenantId: approval.tenantId, now: now.toISOString() });
      const expired = Object.freeze({ ...approval, state: "expired" as const, nonceHash: null });
      await this.#audit.record(approvalAudit("approval_expired", "expired", expired, trusted, "APPROVAL_EXPIRED"));
      throw new ApprovalError("EXPIRED", "Approval request has expired.");
    }
    const updated = await this.#repository.decide({ approvalId: approval.approvalId,
      tenantId: approval.tenantId, nonceHash: hashApprovalNonce(input.nonce), approverId: trusted.principal.principalId,
      decision: input.decision, decidedAt: now.toISOString() });
    if (!updated) throw new ApprovalError("REPLAYED", "Approval nonce was invalid, expired, or already used.");
    await this.#audit.record(approvalAudit(input.decision === "approved" ? "approval_approved" : "approval_rejected",
      input.decision, updated, trusted, input.decision === "approved" ? "APPROVED_BY_HUMAN" : "REJECTED_BY_HUMAN"));
    if (input.decision === "approved") {
      let audited = false;
      try { audited = await this.#repository.markDecisionAudited({ approvalId: updated.approvalId, tenantId: updated.tenantId }); }
      catch { /* fail closed below */ }
      if (!audited) throw new ApprovalError("PERSISTENCE_UNAVAILABLE", "Approval audit state could not be confirmed.");
      return Object.freeze({ ...updated, decisionAudited: true });
    }
    return updated;
  }

  async expire(input: { approvalId: string; context: ResolvedIdentityContext }): Promise<ApprovalRecord> {
    const trusted = identity(input.context); const now = this.#clock();
    let approval: ApprovalRecord | null;
    try { approval = await this.#repository.findById(input.approvalId, trusted.tenant.tenantId); }
    catch { throw new ApprovalError("PERSISTENCE_UNAVAILABLE", "Approval request could not be loaded."); }
    if (!approval || now.getTime() < Date.parse(approval.expiresAt)) {
      throw new ApprovalError("INVALID_STATE", "Approval cannot be expired in its current state.");
    }
    const expired = await this.#repository.expire({ approvalId: approval.approvalId, tenantId: approval.tenantId, now: now.toISOString() });
    if (!expired) throw new ApprovalError("INVALID_STATE", "Approval is not pending or has already transitioned.");
    await this.#audit.record(approvalAudit("approval_expired", "expired", expired, trusted, "APPROVAL_EXPIRED"));
    return expired;
  }

  async consume(input: { approvalId: string; identity: ResolvedIdentityContext; definition: ToolDefinition; arguments: unknown; revalidateAuthorization: () => boolean }): Promise<ApprovalRecord> {
    const trusted = identity(input.identity); const hash = canonicalActionHash({ toolId: input.definition.id,
      version: input.definition.version, action: input.definition.action, arguments: input.arguments });
    if (!input.revalidateAuthorization()) throw new ApprovalError("ACTION_MISMATCH", "Authorization is no longer valid for this operation.");
    const now = this.#clock();
    const consumed = await this.#repository.consume({ approvalId: input.approvalId, identity: trusted,
      toolId: input.definition.id, toolVersion: input.definition.version, action: input.definition.action,
      argumentsHash: hash, now: now.toISOString() });
    if (!consumed) {
      const current = await this.#repository.findById(input.approvalId, trusted.tenant.tenantId);
      if (current?.state === "approved" && now.getTime() >= Date.parse(current.expiresAt)) {
        const expired = await this.#repository.expire({ approvalId: current.approvalId, tenantId: current.tenantId, now: now.toISOString() });
        if (expired) await this.#audit.record(approvalAudit("approval_expired", "expired", expired, trusted, "APPROVAL_EXPIRED"));
        throw new ApprovalError("EXPIRED", "Approved action has expired.");
      }
      throw new ApprovalError("REPLAYED", "Approval is absent, expired, mismatched, or already consumed.");
    }
    await this.#audit.record(approvalAudit("execution", "started", consumed, trusted, "APPROVAL_CONSUMED"));
    return consumed;
  }
}
