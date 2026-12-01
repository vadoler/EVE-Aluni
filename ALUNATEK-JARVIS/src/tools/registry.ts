import type { AuthorizationEngine } from "../authorization/engine.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import { ToolGateway } from "./gateway.ts";
import type { ApprovalService } from "../approvals/service.ts";
import type { AnyToolRegistration, ToolAuditRecord, ToolDefinition, ToolGatewayHandle, ToolRegistration } from "./contracts.ts";

const permissionIds = new Set(["status:read", "analytics:read", "support:respond", "agent:execute", "knowledge:search", "memory:search"]);
const riskLevels = new Set(["low", "moderate", "high", "critical"]);
const resourceClassifications = new Set(["public", "internal", "confidential", "restricted"]);
export type ToolGatewayDependencies = Readonly<{
  contextProvider: () => ResolvedIdentityContext | null | undefined | Promise<ResolvedIdentityContext | null | undefined>;
  authorizationEngine: AuthorizationEngine | (() => AuthorizationEngine);
  auditSink: (record: ToolAuditRecord) => void | Promise<void>;
  approvalService?: ApprovalService | (() => ApprovalService | undefined);
}>;
export class ToolRegistryError extends Error {
  public readonly code: "DUPLICATE_TOOL_ID" | "TOOL_NOT_FOUND" | "TOOL_VERSION_NOT_FOUND" | "INVALID_TOOL_DEFINITION" | "REGISTRY_SEALED";
  constructor(code: ToolRegistryError["code"], message: string) {
    super(message); this.name = "ToolRegistryError"; this.code = code;
  }
}
function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}
function validDefinition(value: unknown): value is ToolDefinition {
  if (typeof value !== "object" || value === null) return false;
  const d = value as Record<string, unknown>;
  const binding = d.tenantBinding;
  return nonEmpty(d.id) && /^[a-z][a-z0-9]*(?:\.[a-z0-9]+)+$/.test(d.id) &&
    nonEmpty(d.version) && /^\d+\.\d+\.\d+$/.test(d.version) &&
    nonEmpty(d.name) && nonEmpty(d.description) &&
    typeof d.inputSchema === "object" && d.inputSchema !== null &&
    typeof (d.inputSchema as { parse?: unknown }).parse === "function" &&
    typeof d.outputSchema === "object" && d.outputSchema !== null &&
    typeof (d.outputSchema as { parse?: unknown }).parse === "function" &&
    nonEmpty(d.requiredPermission) && permissionIds.has(d.requiredPermission) &&
    d.action === "read" && nonEmpty(d.resourceType) &&
    nonEmpty(d.resourceClassification) && resourceClassifications.has(d.resourceClassification) &&
    typeof binding === "object" && binding !== null &&
    (binding as Record<string, unknown>).source === "identity-context" &&
    ((binding as Record<string, unknown>).expectedTenantId === undefined ||
      nonEmpty((binding as Record<string, unknown>).expectedTenantId)) &&
    nonEmpty(d.scope) && riskLevels.has(String(d.riskClassification)) &&
    typeof d.timeoutMs === "number" && Number.isInteger(d.timeoutMs) &&
    d.timeoutMs > 0 && d.timeoutMs <= 10_000 &&
    typeof d.auditRequired === "boolean" && typeof d.idempotent === "boolean" &&
    d.readOnly === true &&
    (d.redactOutputPaths === undefined ||
      (Array.isArray(d.redactOutputPaths) && d.redactOutputPaths.every(nonEmpty)));
}
export class ToolRegistry {
  readonly #registrations = new Map<string, AnyToolRegistration>();
  #sealed = false;
  register(registration: AnyToolRegistration): void {
    if (this.#sealed) throw new ToolRegistryError("REGISTRY_SEALED", "Tool registry is sealed.");
    if (!registration || !validDefinition(registration.definition) || typeof registration.handler !== "function") {
      throw new ToolRegistryError("INVALID_TOOL_DEFINITION", "Tool registration is invalid.");
    }
    if (this.#registrations.has(registration.definition.id)) {
      throw new ToolRegistryError("DUPLICATE_TOOL_ID", "Tool ID is already registered.");
    }
    this.#registrations.set(registration.definition.id, Object.freeze({
      definition: Object.freeze({ ...registration.definition }), handler: registration.handler,
    }));
  }
  seal(): void { this.#sealed = true; }
  resolve(toolId: string, version: string): ToolDefinition { return this.#lookup(toolId, version).definition; }
  createGateway(dependencies: ToolGatewayDependencies): ToolGatewayHandle {
    const gateway = this.createTrustedGateway(dependencies);
    return Object.freeze({ execute: gateway.execute.bind(gateway) });
  }
  /** Host-only Gateway instance; never pass this object to the agent-facing adapter. */
  createTrustedGateway(dependencies: ToolGatewayDependencies): ToolGateway {
    this.seal();
    return new ToolGateway((toolId, version) => this.#lookup(toolId, version), dependencies);
  }
  #lookup(toolId: string, version: string): AnyToolRegistration {
    const registration = this.#registrations.get(toolId);
    if (!registration) throw new ToolRegistryError("TOOL_NOT_FOUND", "Tool is not registered.");
    if (registration.definition.version !== version) {
      throw new ToolRegistryError("TOOL_VERSION_NOT_FOUND", "Tool version is not registered.");
    }
    return registration;
  }
}
