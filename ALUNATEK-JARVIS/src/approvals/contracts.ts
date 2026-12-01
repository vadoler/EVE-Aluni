import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import type { ToolDefinition } from "../tools/contracts.ts";

export type ApprovalState = "pending" | "approved" | "rejected" | "expired" | "consumed";
export type ApprovalDecision = "approved" | "rejected";
export type ApprovalRecord = Readonly<{
  approvalId: string; principalId: string; tenantId: string; agentId: string; toolId: string;
  toolVersion: string; action: string; argumentsHash: string; riskLevel: "high" | "critical";
  createdAt: string; expiresAt: string; state: ApprovalState; approverId: string | null;
  decidedAt: string | null; nonceHash: string | null; decisionAudited: boolean;
}>;
export type ApprovalChallenge = Readonly<{ approval: ApprovalRecord; nonce: string }>;
export type ApprovalCreateInput = Readonly<{
  identity: ResolvedIdentityContext; definition: ToolDefinition; arguments: unknown;
  ttlMs?: number;
}>;
export interface ApprovalRepository {
  create(approval: ApprovalRecord): Promise<void>;
  findById(approvalId: string, tenantId: string): Promise<ApprovalRecord | null>;
  decide(input: Readonly<{ approvalId: string; tenantId: string; nonceHash: string; approverId: string; decision: ApprovalDecision; decidedAt: string }>): Promise<ApprovalRecord | null>;
  markDecisionAudited(input: Readonly<{ approvalId: string; tenantId: string }>): Promise<boolean>;
  expire(input: Readonly<{ approvalId: string; tenantId: string; now: string }>): Promise<ApprovalRecord | null>;
  consume(input: Readonly<{ approvalId: string; identity: ResolvedIdentityContext; toolId: string; toolVersion: string; action: string; argumentsHash: string; now: string }>): Promise<ApprovalRecord | null>;
}
export class ApprovalError extends Error {
  readonly code: "INVALID_REQUEST" | "APPROVER_NOT_ALLOWED" | "SELF_APPROVAL" | "INVALID_STATE" | "EXPIRED" | "ACTION_MISMATCH" | "REPLAYED" | "PERSISTENCE_UNAVAILABLE";
  constructor(code: ApprovalError["code"], message: string) { super(message); this.name = "ApprovalError"; this.code = code; }
}
export type TrustedApprovalActor = ResolvedIdentityContext;

export type ApprovalBoundTool = Pick<ToolDefinition, "id" | "version" | "action" | "riskClassification">;
