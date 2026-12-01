import type { AuthorizationAction, Permission, ResourceClassification } from "../authorization/contracts.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
export interface ValueSchema<T> { parse(value: unknown): T }
export type ToolDefinition<TInput = unknown, TOutput = unknown> = Readonly<{
  id: string; version: string; name: string; description: string;
  inputSchema: ValueSchema<TInput>; outputSchema: ValueSchema<TOutput>;
  requiredPermission: Permission; action: AuthorizationAction; resourceType: string;
  resourceClassification: ResourceClassification;
  tenantBinding: Readonly<{ source: "identity-context"; expectedTenantId?: string }>;
  scope: string; riskClassification: "low" | "moderate" | "high" | "critical";
  timeoutMs: number; auditRequired: boolean; idempotent: boolean; readOnly: true;
  redactOutputPaths?: readonly string[];
}>;
export type ToolHandler<TInput = unknown> = (input: TInput, signal: AbortSignal, identity: ResolvedIdentityContext) => unknown | Promise<unknown>;
export type ToolRegistration<TInput = unknown, TOutput = unknown> = Readonly<{
  definition: ToolDefinition<TInput, TOutput>; handler: ToolHandler<TInput>;
}>;
/** Heterogeneous registry storage for explicitly typed tools. */
export type AnyToolRegistration = ToolRegistration<any, any>;
export type ToolExecutionRequest = Readonly<{ toolId: string; version: string; input: unknown }>;
export type ToolFailureCode =
  | "INVALID_REQUEST" | "CONTEXT_UNAVAILABLE" | "CONTEXT_INVALID" | "TOOL_NOT_FOUND"
  | "TOOL_VERSION_NOT_FOUND" | "INPUT_INVALID" | "TENANT_MISMATCH" | "SCOPE_MISMATCH"
  | "AUTHORIZATION_DENIED" | "AUDIT_UNAVAILABLE" | "APPROVAL_REQUIRED" | "APPROVAL_INVALID" | "TIMEOUT" | "CANCELLED"
  | "HANDLER_FAILED" | "OUTPUT_INVALID";
export type ToolExecutionResult<TOutput = unknown> =
  | Readonly<{ status: "success"; toolId: string; version: string; output: TOutput }>
  | Readonly<{ status: "denied"; code: ToolFailureCode; toolId?: string; version?: string; reasonCode?: string }>
  | Readonly<{ status: "error"; code: ToolFailureCode; toolId?: string; version?: string }>;
export type ToolAuditRecord = Readonly<{
  toolId: string; version: string; permission: Permission;
  outcome: "denied" | "authorized" | "completed" | "failed"; reasonCode: string;
  identity?: ResolvedIdentityContext; correlationId?: string; approvalId?: string; riskLevel?: ToolDefinition["riskClassification"];
}>;
export interface ToolGatewayHandle {
  execute(request: unknown, callerSignal?: AbortSignal): Promise<ToolExecutionResult>;
}
