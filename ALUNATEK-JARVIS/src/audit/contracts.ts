import type { ResolvedIdentityContext } from "../identity/contracts.ts";
export type AuditEventType = "authorization" | "approval_requested" | "approval_approved" | "approval_rejected" | "approval_expired" | "execution" | "execution_failed";
export type AuditOutcome = "allowed" | "denied" | "pending" | "approved" | "rejected" | "expired" | "started" | "failed" | "completed";
export type AuditRiskLevel = "low" | "moderate" | "high" | "critical";
export type SafeAuditMetadata = Readonly<Record<string, string | number | boolean | null>>;
export type AuditEventInput = Readonly<{ correlationId: string; type: AuditEventType; identity?: ResolvedIdentityContext; toolId?: string; toolVersion?: string; action: string; outcome: AuditOutcome; reasonCode: string; riskLevel?: AuditRiskLevel; approvalId?: string; metadata?: Readonly<Record<string, unknown>> }>;
export type AuditEvent = Readonly<{ eventId: string; occurredAt: string; correlationId: string; principalId: string | null; tenantId: string | null; agentId: string | null; sessionId: string | null; toolId: string | null; toolVersion: string | null; action: string; eventType: AuditEventType; outcome: AuditOutcome; reasonCode: string; riskLevel: AuditRiskLevel | null; approvalId: string | null; metadata: SafeAuditMetadata }>;
export interface AuditEventRepository { append(event: AuditEvent): Promise<void> }
export class AuditError extends Error { readonly code: "EVENT_INVALID" | "PERSISTENCE_UNAVAILABLE"; constructor(code: AuditError["code"], message: string) { super(message); this.name = "AuditError"; this.code = code; } }
