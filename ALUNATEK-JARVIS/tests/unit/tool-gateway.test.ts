import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { agentToolInputSchema } from "../../src/tools/agent-request-schema.ts";
import { AuthorizationEngine } from "../../src/authorization/engine.ts";
import type { AuthorizationPolicy } from "../../src/authorization/contracts.ts";
import { resolveIdentityContext } from "../../src/identity/resolve.ts";
import {
  ToolGateway,
  ToolRegistry,
  ToolRegistryError,
  type ToolDefinition,
  type ToolRegistration,
} from "../../src/tools/index.ts";

const identity = resolveIdentityContext({
  principal: { principalId: "principal-test", kind: "human", issuer: "unit-test" },
  tenant: { tenantId: "tenant-test" },
  agent: { agentId: "agent-test", version: "1.0.0" },
  session: { sessionId: "session-test", tenantId: "tenant-test", agentId: "agent-test" },
});

const allowedPolicy: AuthorizationPolicy = {
  rolePermissions: { operator: ["status:read"] },
  principalRoles: { "principal-test": ["operator"] },
  agentPermissionCeilings: { "agent-test": ["status:read"] },
  rules: [{
    policyId: "unit-status-policy",
    effect: "allow",
    permission: "status:read",
    conditions: {
      principalIds: ["principal-test"],
      principalKinds: ["human"],
      agentIds: ["agent-test"],
      tenantIds: ["tenant-test"],
      resourceTypes: ["system-status"],
      actions: ["read"],
      classifications: ["internal"],
      scopes: ["tenant:tenant-test"],
    },
  }],
};

type Payload = { status: string };
function makeRegistration(
  overrides: Partial<ToolDefinition> = {},
  handler: ToolRegistration["handler"] = async () => ({ status: "OK" }),
): ToolRegistration {
  return {
    definition: {
      id: "system.status.read",
      version: "1.0.0",
      name: "System status read",
      description: "Read fixed synthetic status.",
      inputSchema: z.object({}).strict(),
      outputSchema: z.object({ status: z.string() }).strict(),
      requiredPermission: "status:read",
      action: "read",
      resourceType: "system-status",
      resourceClassification: "internal",
      tenantBinding: { source: "identity-context" },
      scope: "tenant:self",
      riskClassification: "low",
      timeoutMs: 500,
      auditRequired: true,
      idempotent: true,
      readOnly: true,
      ...overrides,
    },
    handler,
  };
}

function makeGateway(
  registration = makeRegistration(),
  options: {
    context?: unknown;
    policy?: AuthorizationPolicy;
    auditSink?: (record: unknown) => void | Promise<void>;
  } = {},
): { gateway: ToolGateway; registry: ToolRegistry; audits: unknown[] } {
  const registry = new ToolRegistry();
  registry.register(registration);
  const audits: unknown[] = [];
  const gateway = registry.createGateway({
    contextProvider: () => options.context === undefined ? identity : options.context as typeof identity,
    authorizationEngine: new AuthorizationEngine(options.policy ?? allowedPolicy),
    auditSink: options.auditSink ?? ((record) => { audits.push(record); }),
  }) as ToolGateway;
  return { gateway, registry, audits };
}

const validRequest = {
  toolId: "system.status.read",
  version: "1.0.0",
  input: {},
};

test("registers and resolves an explicit tool definition", () => {
  const registry = new ToolRegistry();
  const registration = makeRegistration();
  registry.register(registration);
  assert.equal(registry.resolve("system.status.read", "1.0.0").name, "System status read");
});

test("rejects duplicate tool IDs", () => {
  const registry = new ToolRegistry();
  registry.register(makeRegistration());
  assert.throws(
    () => registry.register(makeRegistration({}, async () => ({ status: "SECOND" }))),
    (error: unknown) => error instanceof ToolRegistryError && error.code === "DUPLICATE_TOOL_ID",
  );
});

test("registry rejects non-read-only action registrations", () => {
  const registry = new ToolRegistry();
  assert.throws(
    () => registry.register(makeRegistration({ action: "write" } as Partial<ToolDefinition>)),
    (error: unknown) => error instanceof ToolRegistryError && error.code === "INVALID_TOOL_DEFINITION",
  );
});
test("registry resolution denies unknown tool and version", () => {
  const registry = new ToolRegistry();
  registry.register(makeRegistration());
  assert.throws(
    () => registry.resolve("system.missing", "1.0.0"),
    (error: unknown) => error instanceof ToolRegistryError && error.code === "TOOL_NOT_FOUND",
  );
  assert.throws(
    () => registry.resolve("system.status.read", "2.0.0"),
    (error: unknown) => error instanceof ToolRegistryError && error.code === "TOOL_VERSION_NOT_FOUND",
  );
});

test("registry exposes metadata but never exposes the registered handler", () => {
  const registry = new ToolRegistry();
  registry.register(makeRegistration());
  const resolved = registry.resolve("system.status.read", "1.0.0");
  assert.equal("handler" in resolved, false);
  assert.equal("execute" in registry, false);
});

test("input schema failure denies before handler execution", async () => {
  let called = false;
  const registration = makeRegistration({
    inputSchema: z.object({ required: z.string() }).strict(),
  }, async () => { called = true; return { status: "OK" }; });
  const { gateway } = makeGateway(registration);
  const result = await gateway.execute(validRequest);
  assert.deepEqual([result.status, ("code" in result ? result.code : undefined), called], ["denied", "INPUT_INVALID", false]);
});

test("output schema failure returns an error", async () => {
  const { gateway } = makeGateway(makeRegistration({}, async () => ({ unexpected: true })));
  const result = await gateway.execute(validRequest);
  assert.deepEqual([result.status, ("code" in result ? result.code : undefined)], ["error", "OUTPUT_INVALID"]);
});

test("missing trusted context denies", async () => {
  const { gateway } = makeGateway(makeRegistration(), { context: null });
  const result = await gateway.execute(validRequest);
  assert.deepEqual([result.status, ("code" in result ? result.code : undefined)], ["denied", "CONTEXT_UNAVAILABLE"]);
});

test("fabricated context denies", async () => {
  const { gateway } = makeGateway(makeRegistration(), { context: { ...identity } });
  const result = await gateway.execute(validRequest);
  assert.deepEqual([result.status, ("code" in result ? result.code : undefined)], ["denied", "CONTEXT_INVALID"]);
});

test("tenant contract mismatch denies before handler execution", async () => {
  let called = false;
  const registration = makeRegistration({
    tenantBinding: { source: "identity-context", expectedTenantId: "tenant-other" },
  }, async () => { called = true; return { status: "OK" }; });
  const { gateway } = makeGateway(registration);
  const result = await gateway.execute(validRequest);
  assert.deepEqual([result.status, ("code" in result ? result.code : undefined), called], ["denied", "TENANT_MISMATCH", false]);
});

test("unsupported resource scope denies before handler execution", async () => {
  let called = false;
  const registration = makeRegistration({ scope: "tenant:other" }, async () => {
    called = true;
    return { status: "OK" };
  });
  const { gateway } = makeGateway(registration);
  const result = await gateway.execute(validRequest);
  assert.deepEqual([result.status, ("code" in result ? result.code : undefined), called], ["denied", "SCOPE_MISMATCH", false]);
});

test("authorization denial does not execute the registered handler", async () => {
  let called = false;
  const registration = makeRegistration({}, async () => { called = true; return { status: "OK" }; });
  const { gateway } = makeGateway(registration, {
    policy: { ...allowedPolicy, rules: [] },
  });
  const result = await gateway.execute(validRequest);
  assert.deepEqual([result.status, ("code" in result ? result.code : undefined), called], ["denied", "AUTHORIZATION_DENIED", false]);
});

test("timeout aborts the handler and returns a stable error", async () => {
  let aborted = false;
  const registration = makeRegistration({ timeoutMs: 10 }, (_input, signal) =>
    new Promise((resolve) => signal.addEventListener("abort", () => {
      aborted = true;
      resolve({ status: "late" });
    }, { once: true }))
  );
  const { gateway } = makeGateway(registration);
  const result = await gateway.execute(validRequest);
  assert.deepEqual([result.status, ("code" in result ? result.code : undefined), aborted], ["error", "TIMEOUT", true]);
});

test("handler exception is hidden behind a stable error", async () => {
  const { gateway } = makeGateway(makeRegistration({}, async () => {
    throw new Error("sensitive internal detail");
  }));
  const result = await gateway.execute(validRequest);
  assert.deepEqual([result.status, ("code" in result ? result.code : undefined)], ["error", "HANDLER_FAILED"]);
  assert.equal(JSON.stringify(result).includes("sensitive internal detail"), false);
});

test("configured sensitive output paths are redacted", async () => {
  const outputSchema = z.object({ status: z.string(), secret: z.string() }).strict();
  const registration = makeRegistration({
    outputSchema,
    redactOutputPaths: ["secret"],
  }, async () => ({ status: "OK", secret: "private-value" }));
  const { gateway } = makeGateway(registration);
  const result = await gateway.execute(validRequest);
  assert.equal(result.status, "success");
  if (result.status === "success") {
    assert.deepEqual(result.output, { status: "OK", secret: "[REDACTED]" });
    assert.equal(JSON.stringify(result).includes("private-value"), false);
  }
});

test("valid authorized tool call executes and records audit outcomes", async () => {
  const { gateway, audits } = makeGateway();
  const result = await gateway.execute(validRequest);
  assert.deepEqual([result.status, result.toolId, result.version], [
    "success", "system.status.read", "1.0.0",
  ]);
  assert.deepEqual(audits.map((entry) => (entry as { outcome: string }).outcome), [
    "authorized", "completed",
  ]);
});

test("agent-facing schema cannot provide a handler, tenant, or permission", () => {
  assert.equal(agentToolInputSchema.safeParse({}).success, true);
  assert.equal(agentToolInputSchema.safeParse({ handler: "run", tenantId: "other", permission: "agent:execute" }).success, false);
});

test("gateway request cannot provide a handler or authority fields", async () => {
  let called = false;
  const registration = makeRegistration({}, async () => { called = true; return { status: "OK" }; });
  const { gateway } = makeGateway(registration);
  const result = await gateway.execute({
    ...validRequest,
    handler: () => ({ status: "BYPASS" }),
    tenantId: "tenant-other",
    permission: "agent:execute",
  });
  assert.deepEqual([result.status, ("code" in result ? result.code : undefined), called], ["denied", "INVALID_REQUEST", false]);
});

test("prototype_status remains a test-only regression fixture", async () => {
  const { prototypeStatusFixture } = await import("../fixtures/prototype_status.ts");
  assert.equal(prototypeStatusFixture.id, "prototype_status");
  assert.deepEqual(prototypeStatusFixture.execute(), {
    status: "JARVIS_FOUNDATION_OK",
    scope: "isolated-local-foundation",
  });
});