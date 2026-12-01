import { randomUUID } from "node:crypto";
import { propagateIdentityContext } from "../identity/resolve.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import type { AuthorizationDecision, AuthorizationRequest } from "../authorization/contracts.ts";
import type {
  ToolAuditRecord,
  AnyToolRegistration,
  ToolExecutionResult,
  ToolFailureCode,
  ToolGatewayHandle,
  ToolRegistration,
} from "./contracts.ts";
import type { ToolGatewayDependencies } from "./registry.ts";
import type { ApprovalService } from "../approvals/service.ts";
import { ApprovalError } from "../approvals/contracts.ts";

type RegistrationResolver = (toolId: string, version: string) => AnyToolRegistration;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validRequest(value: unknown): value is { toolId: string; version: string; input: unknown } {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  return keys.every((key) => key === "toolId" || key === "version" || key === "input") &&
    keys.includes("toolId") && keys.includes("version") && keys.includes("input") &&
    typeof value.toolId === "string" && value.toolId.length > 0 &&
    typeof value.version === "string" && value.version.length > 0;
}

function result(
  status: "denied" | "error",
  code: ToolFailureCode,
  toolId?: string,
  version?: string,
  reasonCode?: string,
): ToolExecutionResult {
  return Object.freeze({
    status,
    code,
    ...(toolId ? { toolId } : {}),
    ...(version ? { version } : {}),
    ...(reasonCode ? { reasonCode } : {}),
  });
}

function authorizationRequest(
  identity: ResolvedIdentityContext,
  registration: ToolRegistration,
): AuthorizationRequest {
  const definition = registration.definition;
  return {
    identity,
    permission: definition.requiredPermission,
    action: definition.action,
    resource: {
      resourceId: definition.id,
      resourceType: definition.resourceType,
      tenantId: identity.tenant.tenantId,
      classification: definition.resourceClassification,
      scope: "tenant:" + identity.tenant.tenantId,
    },
  };
}

function redactPath(output: unknown, path: readonly string[]): unknown {
  if (path.length === 0 || typeof output !== "object" || output === null) return output;
  if (Array.isArray(output)) return output.map((item) => redactPath(item, path));
  const [head, ...tail] = path;
  const clone: Record<string, unknown> = { ...(output as Record<string, unknown>) };
  if (!Object.prototype.hasOwnProperty.call(clone, head)) return clone;
  clone[head] = tail.length > 0 ? redactPath(clone[head], tail) : "[REDACTED]";
  return clone;
}

function redactOutput(output: unknown, paths: readonly string[] | undefined): unknown {
  if (!paths || paths.length === 0) return output;
  return paths.reduce((current, path) => redactPath(current, path.split(".")), output);
}

function auditRecord(
  registration: ToolRegistration,
  outcome: ToolAuditRecord["outcome"],
  reasonCode: string,
  approvalId?: string,
): ToolAuditRecord {
  return Object.freeze({
    toolId: registration.definition.id,
    version: registration.definition.version,
    permission: registration.definition.requiredPermission,
    outcome,
    reasonCode,
    ...(approvalId ? { approvalId } : {}),
  });
}

function registryFailure(error: unknown): ToolExecutionResult | undefined {
  if (!(error instanceof Error) || !("code" in error)) return undefined;
  const code = (error as Error & { code: string }).code;
  if (code === "TOOL_NOT_FOUND") return result("denied", "TOOL_NOT_FOUND");
  if (code === "TOOL_VERSION_NOT_FOUND") return result("denied", "TOOL_VERSION_NOT_FOUND");
  return undefined;
}

export class ToolGateway implements ToolGatewayHandle {
  readonly #resolveRegistration: RegistrationResolver;
  readonly #dependencies: ToolGatewayDependencies;

  constructor(resolveRegistration: RegistrationResolver, dependencies: ToolGatewayDependencies) {
    this.#resolveRegistration = resolveRegistration;
    this.#dependencies = dependencies;
  }

  async execute(request: unknown, callerSignal?: AbortSignal): Promise<ToolExecutionResult> {
    return this.#execute(request, undefined, callerSignal);
  }

  /** Trusted host-only entry point. The Eve/agent-facing handle exposes only execute(). */
  async executeWithApproval(request: unknown, approvalId: string, callerSignal?: AbortSignal): Promise<ToolExecutionResult> {
    if (typeof approvalId !== "string" || !/^[0-9a-f-]{36}$/.test(approvalId)) {
      return result("denied", "APPROVAL_INVALID");
    }
    return this.#execute(request, approvalId, callerSignal);
  }

  async #execute(request: unknown, approvalId: string | undefined, callerSignal?: AbortSignal): Promise<ToolExecutionResult> {
    if (!validRequest(request)) return result("denied", "INVALID_REQUEST");
    const correlationId = approvalId ?? randomUUID();

    let identity: ResolvedIdentityContext;
    try {
      const providedContext = await this.#dependencies.contextProvider();
      if (!providedContext) {
        return result("denied", "CONTEXT_UNAVAILABLE", request.toolId, request.version);
      }
      identity = propagateIdentityContext(providedContext, (trusted) => trusted);
    } catch {
      return result("denied", "CONTEXT_INVALID", request.toolId, request.version);
    }

    let registration: ToolRegistration;
    try {
      registration = this.#resolveRegistration(request.toolId, request.version);
    } catch (error) {
      return registryFailure(error) ??
        result("denied", "TOOL_NOT_FOUND", request.toolId, request.version);
    }
    const definition = registration.definition;

    let parsedInput: unknown;
    try {
      parsedInput = definition.inputSchema.parse(request.input);
    } catch {
      await this.#audit(registration, "denied", "INPUT_INVALID", undefined, correlationId, approvalId);
      return result("denied", "INPUT_INVALID", definition.id, definition.version);
    }

    if (definition.tenantBinding.source !== "identity-context" ||
        (definition.tenantBinding.expectedTenantId !== undefined &&
          definition.tenantBinding.expectedTenantId !== identity.tenant.tenantId) ||
        identity.session.tenantId !== identity.tenant.tenantId) {
      await this.#audit(registration, "denied", "TENANT_MISMATCH", identity, correlationId, approvalId);
      return result("denied", "TENANT_MISMATCH", definition.id, definition.version);
    }
    if (definition.scope !== "tenant:self") {
      await this.#audit(registration, "denied", "SCOPE_MISMATCH", identity, correlationId, approvalId);
      return result("denied", "SCOPE_MISMATCH", definition.id, definition.version);
    }

    let decision: AuthorizationDecision;
    try {
      const configured = this.#dependencies.authorizationEngine;
      const engine = typeof configured === "function" ? configured() : configured;
      decision = engine.evaluate(authorizationRequest(identity, registration));
    } catch {
      await this.#audit(registration, "denied", "AUTHORIZATION_ERROR", identity, correlationId, approvalId);
      return result("denied", "AUTHORIZATION_DENIED", definition.id, definition.version);
    }
    if (decision.effect !== "allow") {
      await this.#audit(registration, "denied", decision.reasonCode, identity, correlationId, approvalId);
      return result(
        "denied",
        "AUTHORIZATION_DENIED",
        definition.id,
        definition.version,
        decision.reasonCode,
      );
    }
    if (!(await this.#audit(registration, "authorized", decision.reasonCode, identity, correlationId, approvalId))) {
      return result("denied", "AUDIT_UNAVAILABLE", definition.id, definition.version);
    }

    const approvalRequired = definition.riskClassification === "high" || definition.riskClassification === "critical";
    if (approvalRequired && !approvalId) {
      await this.#audit(registration, "denied", "APPROVAL_REQUIRED", identity, correlationId, approvalId);
      return result("denied", "APPROVAL_REQUIRED", definition.id, definition.version);
    }
    if (!approvalRequired && approvalId) {
      await this.#audit(registration, "denied", "APPROVAL_NOT_APPLICABLE", identity, correlationId, approvalId);
      return result("denied", "APPROVAL_INVALID", definition.id, definition.version);
    }
    if (approvalRequired) {
      const configuredApproval = this.#dependencies.approvalService;
      const approvalService = typeof configuredApproval === "function" ? configuredApproval() : configuredApproval;
      if (!approvalService || !approvalId) {
        await this.#audit(registration, "denied", "APPROVAL_SERVICE_UNAVAILABLE", identity, correlationId, approvalId);
        return result("denied", "APPROVAL_INVALID", definition.id, definition.version);
      }
      try {
        await approvalService.consume({ approvalId, identity, definition, arguments: parsedInput,
          revalidateAuthorization: () => {
            const configured = this.#dependencies.authorizationEngine;
            const current = typeof configured === "function" ? configured() : configured;
            return current.evaluate(authorizationRequest(identity, registration)).effect === "allow";
          } });
      } catch (error) {
        await this.#audit(registration, "denied", error instanceof ApprovalError ? error.code : "APPROVAL_INVALID", identity, correlationId, approvalId);
        return result("denied", "APPROVAL_INVALID", definition.id, definition.version,
          error instanceof ApprovalError ? error.code : undefined);
      }
    }

    const controller = new AbortController();
    let cancelled = false;
    if (callerSignal?.aborted) {
      controller.abort();
      await this.#audit(registration, "failed", "CANCELLED", identity, correlationId, approvalId);
      return result("error", "CANCELLED", definition.id, definition.version);
    }

    let rejectCancellation: (reason?: unknown) => void = () => {};
    const abortFromCaller = () => {
      cancelled = true;
      controller.abort();
      rejectCancellation(new Error("CALLER_CANCELLED"));
    };
    const cancellation = new Promise<never>((_resolve, reject) => {
      rejectCancellation = reject;
      callerSignal?.addEventListener("abort", abortFromCaller, { once: true });
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error("TOOL_TIMEOUT"));
        controller.abort();
      }, definition.timeoutMs);
    });

    let rawOutput: unknown;
    try {
      rawOutput = await Promise.race([
        Promise.resolve().then(() => registration.handler(parsedInput, controller.signal, identity)),
        timeout,
        cancellation,
      ]);
    } catch {
      if (timedOut) {
        await this.#audit(registration, "failed", "TIMEOUT", identity, correlationId, approvalId);
        return result("error", "TIMEOUT", definition.id, definition.version);
      }
      if (cancelled) {
        await this.#audit(registration, "failed", "CANCELLED", identity, correlationId, approvalId);
        return result("error", "CANCELLED", definition.id, definition.version);
      }
      await this.#audit(registration, "failed", "HANDLER_FAILED", identity, correlationId, approvalId);
      return result("error", "HANDLER_FAILED", definition.id, definition.version);
    } finally {
      if (timer) clearTimeout(timer);
    }

    let safeOutput: unknown;
    try {
      const parsedOutput = definition.outputSchema.parse(rawOutput);
      safeOutput = definition.outputSchema.parse(
        redactOutput(parsedOutput, definition.redactOutputPaths),
      );
    } catch {
      await this.#audit(registration, "failed", "OUTPUT_INVALID", identity, correlationId, approvalId);
      return result("error", "OUTPUT_INVALID", definition.id, definition.version);
    }
    if (!(await this.#audit(registration, "completed", decision.reasonCode, identity, correlationId, approvalId))) {
      return result("error", "AUDIT_UNAVAILABLE", definition.id, definition.version);
    }
    return Object.freeze({
      status: "success",
      toolId: definition.id,
      version: definition.version,
      output: safeOutput,
    });
  }

  async #audit(
    registration: ToolRegistration,
    outcome: ToolAuditRecord["outcome"],
    reasonCode: string,
    identity?: ResolvedIdentityContext,
    correlationId: string = randomUUID(),
    approvalId?: string,
  ): Promise<boolean> {
    if (!registration.definition.auditRequired) return true;
    try {
      await this.#dependencies.auditSink(Object.freeze({ ...auditRecord(registration, outcome, reasonCode, approvalId), identity,
        correlationId, riskLevel: registration.definition.riskClassification }));
      return true;
    } catch {
      return false;
    }
  }
}
