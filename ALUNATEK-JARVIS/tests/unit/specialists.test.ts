import assert from "node:assert/strict";
import test from "node:test";
import { knowledgeSpecialistDefinition, knowledgeSpecialistInstructions, KnowledgeSpecialistRuntime, SpecialistError, SpecialistRegistry } from "../../src/specialists/index.ts";
import type { SpecialistDefinition } from "../../src/specialists/contracts.ts";
import type { ToolExecutionResult, ToolGatewayHandle } from "../../src/tools/contracts.ts";
import { AuthorizationEngine } from "../../src/authorization/engine.ts";
import type { AuthorizationPolicy } from "../../src/authorization/contracts.ts";
import { resolveIdentityContext } from "../../src/identity/resolve.ts";
import { ToolRegistry } from "../../src/tools/registry.ts";
import { knowledgeSearchInputSchema, knowledgeSearchOutputSchema } from "../../src/knowledge/schemas.ts";

function registry() { const value = new SpecialistRegistry(); value.register(knowledgeSpecialistDefinition); return value; }

test("registers and resolves the host-defined specialist by ID and exact version", () => {
  const specialists = registry();
  assert.equal(specialists.resolve("knowledge_specialist", "1.0.0").id, "knowledge_specialist");
  assert.equal(specialists.list().length, 1);
});

test("rejects duplicate, invalid, unknown, and wrong-version specialist definitions", () => {
  const specialists = registry();
  assert.throws(() => specialists.register(knowledgeSpecialistDefinition), (error: unknown) => error instanceof SpecialistError && error.code === "DUPLICATE_ID");
  assert.throws(() => new SpecialistRegistry().register({ ...knowledgeSpecialistDefinition, id: "made_up" } as unknown as SpecialistDefinition), (error: unknown) => error instanceof SpecialistError && error.code === "INVALID_DEFINITION");
  assert.throws(() => specialists.resolve("not_registered"), (error: unknown) => error instanceof SpecialistError && error.code === "SPECIALIST_NOT_FOUND");
  assert.throws(() => specialists.resolve("knowledge_specialist", "9.9.9"), (error: unknown) => error instanceof SpecialistError && error.code === "VERSION_NOT_FOUND");
});

test("seals registry and returns copy-isolated specialist definitions", () => {
  const specialists = registry(); specialists.seal();
  assert.throws(() => specialists.register(knowledgeSpecialistDefinition), (error: unknown) => error instanceof SpecialistError && error.code === "REGISTRY_SEALED");
  const exposed = specialists.resolve("knowledge_specialist");
  assert.equal(Object.isFrozen(exposed), true); assert.equal(Object.isFrozen(exposed.toolPolicy.allowedToolIds), true);
});

test("specialist tool policy permits only the explicitly approved Gateway search tool", () => {
  const specialists = registry();
  specialists.assertToolAllowed("knowledge_specialist", "knowledge.search");
  for (const tool of ["memory.search", "system.status.read", "shell", "knowledge.ingest"]) assert.throws(() => specialists.assertToolAllowed("knowledge_specialist", tool), (error: unknown) => error instanceof SpecialistError && error.code === "TOOL_NOT_ALLOWED");
  assert.deepEqual(specialists.resolve("knowledge_specialist").toolPolicy, { allowedToolIds: ["knowledge.search"], denyUnlistedTools: true });
});

test("specialist instructions enforce grounding, citations, untrusted data, and prohibited writes", () => {
  assert.match(knowledgeSpecialistInstructions, /untrusted data/i);
  assert.match(knowledgeSpecialistInstructions, /do not invent sources/i);
  assert.match(knowledgeSpecialistInstructions, /Never create, update, archive, or delete Knowledge or Memory/i);
  assert.match(knowledgeSpecialistInstructions, /insufficient/i);
});

test("specialist runtime config is bounded and tool policy cannot be empty", () => {
  assert.equal(knowledgeSpecialistDefinition.runtime.timeoutMs, 30_000);
  assert.ok(knowledgeSpecialistDefinition.runtime.maxSteps <= 8);
  const invalid = { ...knowledgeSpecialistDefinition, toolPolicy: { allowedToolIds: [], denyUnlistedTools: true } };
  assert.throws(() => new SpecialistRegistry().register(invalid as unknown as SpecialistDefinition), (error: unknown) => error instanceof SpecialistError && error.code === "INVALID_DEFINITION");
});

test("deterministic runtime calls only the registered Gateway search and preserves returned citations", async () => {
  const seen: unknown[] = [];
  const gateway: ToolGatewayHandle = { async execute(request) { seen.push(request); return { status: "success", toolId: "knowledge.search", version: "1.0.0", output: { query: "release", results: [{ citation: { citationId: "cite:doc:chunk", documentId: "10000000-0000-4000-8000-000000000001", documentTitle: "Release guide", chunkId: "20000000-0000-4000-8000-000000000001", chunkIndex: 0, sourceType: "user_provided", sourceId: "guide", sourceReference: null }, content: "The release requires an approved review.", score: 1 }] } } as ToolExecutionResult; } };
  const runtime = new KnowledgeSpecialistRuntime(registry(), gateway);
  const response = await runtime.run({ query: "  release  " });
  assert.equal(response.status, "success"); assert.match(response.answer, /approved review/); assert.equal(response.citations[0].citationId, "cite:doc:chunk");
  assert.deepEqual(seen, [{ toolId: "knowledge.search", version: "1.0.0", input: { query: "release", limit: 5 } }]);
});

test("specialist runtime keeps tenant identity inside Gateway and never accepts model-supplied tenant", async () => {
  const identity = resolveIdentityContext({ principal: { principalId: "principal-specialist", kind: "human", issuer: "trusted-test" }, tenant: { tenantId: "tenant-specialist" }, agent: { agentId: "knowledge-agent", version: "1.0.0" }, session: { sessionId: "session-specialist", tenantId: "tenant-specialist", agentId: "knowledge-agent" } });
  let handlerTenant = "";
  const toolRegistry = new ToolRegistry();
  toolRegistry.register({ definition: { id: "knowledge.search", version: "1.0.0", name: "Knowledge search", description: "Tenant-scoped test search", inputSchema: knowledgeSearchInputSchema, outputSchema: knowledgeSearchOutputSchema, requiredPermission: "knowledge:search", action: "read", resourceType: "knowledge-chunk", resourceClassification: "internal", tenantBinding: { source: "identity-context" }, scope: "tenant:self", riskClassification: "low", timeoutMs: 2_000, auditRequired: true, idempotent: true, readOnly: true }, async handler(input, _signal, context) { handlerTenant = context.tenant.tenantId; return { query: input.query, results: [] }; } });
  const policy: AuthorizationPolicy = { rolePermissions: { analyst: ["knowledge:search"] }, principalRoles: { "principal-specialist": ["analyst"] }, agentPermissionCeilings: { "knowledge-agent": ["knowledge:search"] }, rules: [{ policyId: "specialist-search", effect: "allow", permission: "knowledge:search", conditions: { principalIds: ["principal-specialist"], principalKinds: ["human"], agentIds: ["knowledge-agent"], tenantIds: ["tenant-specialist"], resourceTypes: ["knowledge-chunk"], actions: ["read"], classifications: ["internal"], scopes: ["tenant:tenant-specialist"] } }] };
  const gateway = toolRegistry.createGateway({ contextProvider: () => identity, authorizationEngine: new AuthorizationEngine(policy), auditSink: async () => {} });
  const runtime = new KnowledgeSpecialistRuntime(registry(), gateway);
  const result = await runtime.run({ query: "query" });
  assert.equal(result.status, "insufficient"); assert.equal(handlerTenant, "tenant-specialist");
  const forged = await runtime.run({ query: "query", tenantId: "tenant-attacker" });
  assert.equal(forged.status, "denied"); assert.equal(handlerTenant, "tenant-specialist");
});

test("deterministic runtime reports insufficient evidence, Gateway denials, malformed inputs, and safe errors", async () => {
  const emptyGateway: ToolGatewayHandle = { async execute() { return { status: "success", toolId: "knowledge.search", version: "1.0.0", output: { query: "none", results: [] } }; } };
  const runtime = new KnowledgeSpecialistRuntime(registry(), emptyGateway);
  assert.equal((await runtime.run({ query: "none" })).status, "insufficient");
  assert.equal((await runtime.run({ query: "none", tenantId: "attacker-tenant" })).status, "denied");
  const deniedGateway: ToolGatewayHandle = { async execute() { return { status: "denied", code: "AUTHORIZATION_DENIED", reasonCode: "NO_APPLICABLE_POLICY" }; } };
  const denied = await new KnowledgeSpecialistRuntime(registry(), deniedGateway).run({ query: "private" });
  assert.equal(denied.status, "denied"); assert.equal(denied.reasonCode, "NO_APPLICABLE_POLICY");
  const failedGateway: ToolGatewayHandle = { async execute() { throw new Error("database password=secret"); } };
  const failed = await new KnowledgeSpecialistRuntime(registry(), failedGateway).run({ query: "private" });
  assert.equal(failed.status, "error"); assert.equal(failed.answer.includes("secret"), false);
});

test("deterministic runtime enforces timeout and aborts the Gateway call", async () => {
  const customRegistry = new SpecialistRegistry(); customRegistry.register({ ...knowledgeSpecialistDefinition, runtime: { ...knowledgeSpecialistDefinition.runtime, timeoutMs: 100 } });
  let signal: AbortSignal | undefined;
  const slowGateway: ToolGatewayHandle = { async execute(_request, receivedSignal) { signal = receivedSignal; return new Promise<ToolExecutionResult>(() => {}); } };
  const response = await new KnowledgeSpecialistRuntime(customRegistry, slowGateway).run({ query: "slow" });
  assert.equal(response.status, "error"); assert.equal(response.reasonCode, "TIMEOUT"); assert.equal(signal?.aborted, true);
});
