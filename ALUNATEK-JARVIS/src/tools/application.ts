import { AuthorizationEngine } from "../authorization/engine.ts";
import type { AuthorizationPolicy } from "../authorization/contracts.ts";
import { resolveIdentityContext } from "../identity/resolve.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import type { ToolAuditRecord, ToolExecutionResult, ToolExecutionRequest, ToolGatewayHandle } from "./contracts.ts";
import { ToolRegistry } from "./registry.ts";
import { systemStatusReadRegistration } from "./status-definition.ts";
import type { ApprovalService } from "../approvals/service.ts";
import type { KnowledgeService } from "../knowledge/service.ts";
import { createKnowledgeSearchRegistration } from "../knowledge/search-tool.ts";
import type { MemoryService } from "../memory/service.ts";
import { createMemorySearchRegistration } from "../memory/search-tool.ts";

export type ApplicationToolGatewayConfiguration = Readonly<{
  contextProvider: () => ResolvedIdentityContext | null | undefined | Promise<ResolvedIdentityContext | null | undefined>;
  authorizationEngine: AuthorizationEngine;
  auditSink: (record: ToolAuditRecord) => void | Promise<void>;
  approvalService?: ApprovalService;
  knowledgeService?: KnowledgeService;
  memoryService?: MemoryService;
}>;

let hostConfiguration: ApplicationToolGatewayConfiguration | null = null;
const registry = new ToolRegistry();
registry.register(systemStatusReadRegistration);
registry.register(createKnowledgeSearchRegistration(() => hostConfiguration?.knowledgeService));
registry.register(createMemorySearchRegistration(() => hostConfiguration?.memoryService));
registry.seal();
const inMemoryAudit: ToolAuditRecord[] = [];
const denyByDefaultEngine = new AuthorizationEngine({
  rolePermissions: {},
  principalRoles: {},
  agentPermissionCeilings: {},
  rules: [],
});
function isProductionEnvironment(): boolean {
  return process.env.NODE_ENV === "production" ||
    process.env.JARVIS_ENVIRONMENT === "production" ||
    process.env.VERCEL_ENV === "production";
}

function evalContext(): ResolvedIdentityContext | null {
  if (isProductionEnvironment() || process.env.JARVIS_EVAL_MODE !== "1") return null;
  const input = process.env.JARVIS_EVAL_CONTEXT_INPUT;
  if (!input) return null;
  try {
    return resolveIdentityContext(JSON.parse(input));
  } catch {
    return null;
  }
}

function evalAuthorizationEngine(): AuthorizationEngine | null {
  if (isProductionEnvironment() || process.env.JARVIS_EVAL_MODE !== "1") return null;
  const policyInput = process.env.JARVIS_EVAL_AUTH_POLICY;
  if (!policyInput) return null;
  try {
    return new AuthorizationEngine(JSON.parse(policyInput) as AuthorizationPolicy);
  } catch {
    return null;
  }
}

const trustedGateway = registry.createTrustedGateway({
  contextProvider: () => {
    if (hostConfiguration) return hostConfiguration.contextProvider();
    return evalContext();
  },
  authorizationEngine: () =>
    hostConfiguration?.authorizationEngine ?? evalAuthorizationEngine() ?? denyByDefaultEngine,
  auditSink: async (record) => {
    if (hostConfiguration) await hostConfiguration.auditSink(record);
    else inMemoryAudit.push(record);
  },
  approvalService: () => hostConfiguration?.approvalService,
});
const gateway: ToolGatewayHandle = Object.freeze({ execute: trustedGateway.execute.bind(trustedGateway) });

export function configureApplicationToolGateway(
  configuration: ApplicationToolGatewayConfiguration | null,
): void {
  hostConfiguration = configuration;
}

export function executeApplicationTool(
  request: ToolExecutionRequest,
  callerSignal?: AbortSignal,
): Promise<ToolExecutionResult> {
  return gateway.execute(request, callerSignal);
}

/** Host-only entry point; the Eve adapter deliberately exposes executeApplicationTool only. */
export async function executeApplicationToolWithApproval(
  request: ToolExecutionRequest,
  approvalId: string,
  callerSignal?: AbortSignal,
): Promise<ToolExecutionResult> {
  return trustedGateway.executeWithApproval(request, approvalId, callerSignal);
}

export function getInMemoryAuditSnapshot(): readonly ToolAuditRecord[] {
  return Object.freeze([...inMemoryAudit]);
}
