import { randomUUID } from "node:crypto";
import { propagateIdentityContext } from "../identity/resolve.ts";
import { AuditError, type AuditEvent, type AuditEventInput, type AuditEventRepository, type SafeAuditMetadata } from "./contracts.ts";

const allowedMetadataKeys = new Set(["authorizationReason", "toolOutcome", "approvalState", "executionCode"]);
const eventTypes = new Set(["authorization", "approval_requested", "approval_approved", "approval_rejected", "approval_expired", "execution", "execution_failed"]);
const outcomes = new Set(["allowed", "denied", "pending", "approved", "rejected", "expired", "started", "failed", "completed"]);
const risks = new Set(["low", "moderate", "high", "critical"]);
const safeToken = /^[A-Za-z0-9_.:-]{1,128}$/;
function sanitizeMetadata(input: Readonly<Record<string, unknown>> | undefined): SafeAuditMetadata {
  const output: Record<string, string | number | boolean | null> = {};
  if (!input) return Object.freeze(output);
  for (const [key, value] of Object.entries(input)) {
    if (!allowedMetadataKeys.has(key)) continue;
    if (typeof value === "string") output[key] = safeToken.test(value) ? value : "[REDACTED]";
    else if (typeof value === "number" && Number.isFinite(value)) output[key] = value;
    else if (typeof value === "boolean" || value === null) output[key] = value;
  }
  return Object.freeze(output);
}
function validInput(input: AuditEventInput): boolean {
  return safeToken.test(input.correlationId) && safeToken.test(input.action) && safeToken.test(input.reasonCode) &&
    eventTypes.has(input.type) && outcomes.has(input.outcome) && (input.riskLevel === undefined || risks.has(input.riskLevel)) &&
    (input.toolId === undefined || safeToken.test(input.toolId)) &&
    (input.toolVersion === undefined || safeToken.test(input.toolVersion)) &&
    (input.approvalId === undefined || safeToken.test(input.approvalId));
}
export class SecurityAuditService {
  readonly #repository: AuditEventRepository;
  readonly #clock: () => Date;
  readonly #id: () => string;
  constructor(repository: AuditEventRepository, options: { clock?: () => Date; id?: () => string } = {}) {
    this.#repository = repository; this.#clock = options.clock ?? (() => new Date()); this.#id = options.id ?? randomUUID;
  }
  async record(input: AuditEventInput): Promise<AuditEvent> {
    if (!validInput(input)) throw new AuditError("EVENT_INVALID", "Audit event contains invalid identifiers.");
    let context: { principalId: string; tenantId: string; agentId: string; sessionId: string } | null = null;
    if (input.identity) {
      try { context = propagateIdentityContext(input.identity, (trusted) => ({ principalId: trusted.principal.principalId, tenantId: trusted.tenant.tenantId, agentId: trusted.agent.agentId, sessionId: trusted.session.sessionId })); }
      catch { throw new AuditError("EVENT_INVALID", "Audit event identity context is not verified."); }
      if (![context.principalId, context.tenantId, context.agentId, context.sessionId].every((value) => safeToken.test(value))) {
        throw new AuditError("EVENT_INVALID", "Audit event identity references are invalid.");
      }
    }
    const occurredAt = this.#clock();
    if (!Number.isFinite(occurredAt.getTime())) throw new AuditError("EVENT_INVALID", "Audit timestamp is invalid.");
    const event: AuditEvent = Object.freeze({ eventId: this.#id(), occurredAt: occurredAt.toISOString(), correlationId: input.correlationId,
      principalId: context?.principalId ?? null, tenantId: context?.tenantId ?? null, agentId: context?.agentId ?? null, sessionId: context?.sessionId ?? null,
      toolId: input.toolId ?? null, toolVersion: input.toolVersion ?? null, action: input.action, eventType: input.type, outcome: input.outcome,
      reasonCode: input.reasonCode, riskLevel: input.riskLevel ?? null, approvalId: input.approvalId ?? null, metadata: sanitizeMetadata(input.metadata) });
    try { await this.#repository.append(event); }
    catch { throw new AuditError("PERSISTENCE_UNAVAILABLE", "Audit event could not be persisted."); }
    return event;
  }
}
