import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { SecurityAuditService } from "../../src/audit/service.ts";
import { PostgresAuditEventRepository } from "../../src/audit/postgres-repository.ts";
import { createToolGatewayAuditSink } from "../../src/audit/tool-gateway-sink.ts";
import type { AuditEvent } from "../../src/audit/contracts.ts";
import { ApprovalError, ApprovalService, PostgresApprovalRepository, canonicalActionHash, hashApprovalNonce, type ApprovalRecord, type ApprovalRepository } from "../../src/approvals/index.ts";
import { AuthorizationEngine } from "../../src/authorization/engine.ts";
import type { AuthorizationPolicy } from "../../src/authorization/contracts.ts";
import { resolveIdentityContext } from "../../src/identity/resolve.ts";
import { ToolRegistry, type ToolDefinition, type ToolRegistration } from "../../src/tools/index.ts";
import type { SqlExecutor, SqlQueryResult } from "../../src/persistence/database.ts";
import { createPostgresSecurityServices } from "../../src/security/postgres-composition.ts";

const identity = resolveIdentityContext({ principal: { principalId: "human-requester", kind: "human", issuer: "trusted-test" }, tenant: { tenantId: "tenant-a" }, agent: { agentId: "agent-test", version: "1.0.0" }, session: { sessionId: "session-a", tenantId: "tenant-a", agentId: "agent-test" } });
const reviewer = resolveIdentityContext({ principal: { principalId: "human-reviewer", kind: "human", issuer: "trusted-test" }, tenant: { tenantId: "tenant-a" }, agent: { agentId: "agent-test", version: "1.0.0" }, session: { sessionId: "session-review", tenantId: "tenant-a", agentId: "agent-test" } });
const otherTenant = resolveIdentityContext({ principal: { principalId: "human-requester", kind: "human", issuer: "trusted-test" }, tenant: { tenantId: "tenant-b" }, agent: { agentId: "agent-test", version: "1.0.0" }, session: { sessionId: "session-b", tenantId: "tenant-b", agentId: "agent-test" } });

class MemoryApprovalRepository implements ApprovalRepository {
  readonly records = new Map<string, ApprovalRecord>();
  async create(record: ApprovalRecord) { this.records.set(record.approvalId, record); }
  async findById(approvalId: string, tenantId: string) { const record = this.records.get(approvalId); return record?.tenantId === tenantId ? record : null; }
  async decide(input: Parameters<ApprovalRepository["decide"]>[0]) {
    const r = this.records.get(input.approvalId);
    if (!r || r.state !== "pending" || r.tenantId !== input.tenantId || r.nonceHash !== input.nonceHash || Date.parse(r.expiresAt) <= Date.parse(input.decidedAt)) return null;
    const updated = Object.freeze({ ...r, state: input.decision, approverId: input.approverId, decidedAt: input.decidedAt, nonceHash: null }) as ApprovalRecord;
    this.records.set(r.approvalId, updated); return updated;
  }
  async markDecisionAudited(input: Parameters<ApprovalRepository["markDecisionAudited"]>[0]) {
    const r = this.records.get(input.approvalId);
    if (!r || r.tenantId !== input.tenantId || r.state !== "approved" || r.decisionAudited) return false;
    this.records.set(input.approvalId, Object.freeze({ ...r, decisionAudited: true })); return true;
  }
  async expire(input: Parameters<ApprovalRepository["expire"]>[0]) {
    const r = this.records.get(input.approvalId);
    if (!r || (r.state !== "pending" && r.state !== "approved") || r.tenantId !== input.tenantId || Date.parse(r.expiresAt) > Date.parse(input.now)) return null;
    const updated = Object.freeze({ ...r, state: "expired" as const, nonceHash: null }); this.records.set(r.approvalId, updated); return updated;
  }
  async consume(input: Parameters<ApprovalRepository["consume"]>[0]) {
    const r = this.records.get(input.approvalId); const i = input.identity;
    if (!r || r.state !== "approved" || !r.decisionAudited || r.tenantId !== i.tenant.tenantId || r.principalId !== i.principal.principalId || r.agentId !== i.agent.agentId || r.toolId !== input.toolId || r.toolVersion !== input.toolVersion || r.action !== input.action || r.argumentsHash !== input.argumentsHash || Date.parse(r.expiresAt) <= Date.parse(input.now)) return null;
    const updated = Object.freeze({ ...r, state: "consumed" as const }); this.records.set(r.approvalId, updated); return updated;
  }
}
const auditEvents: AuditEvent[] = [];
function makeServices(now = new Date("2026-12-01T12:00:00.000Z")) {
  auditEvents.length = 0;
  const audit = new SecurityAuditService({ async append(event) { auditEvents.push(event); } }, { clock: () => new Date(now), id: () => `event-${auditEvents.length + 1}` });
  const repository = new MemoryApprovalRepository();
  const approvals = new ApprovalService(repository, audit, { clock: () => new Date(now), id: () => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", nonce: () => "single-use-nonce", authorizeApprover: () => true });
  return { audit, repository, approvals };
}
const definition: ToolDefinition = { id: "report.export.preview", version: "1.0.0", name: "Export preview", description: "Synthetic read-only high risk preview.", inputSchema: z.object({ reportId: z.string() }).strict(), outputSchema: z.object({ ready: z.boolean() }).strict(), requiredPermission: "status:read", action: "read", resourceType: "system-status", resourceClassification: "internal", tenantBinding: { source: "identity-context" }, scope: "tenant:self", riskClassification: "high", timeoutMs: 1000, auditRequired: true, idempotent: true, readOnly: true };
const args = { reportId: "report-1" };
const policy: AuthorizationPolicy = { rolePermissions: { operator: ["status:read"] }, principalRoles: { "human-requester": ["operator"] }, agentPermissionCeilings: { "agent-test": ["status:read"] }, rules: [{ policyId: "high-read-policy", effect: "allow", permission: "status:read", conditions: { principalIds: ["human-requester"], principalKinds: ["human"], agentIds: ["agent-test"], tenantIds: ["tenant-a"], resourceTypes: ["system-status"], actions: ["read"], classifications: ["internal"], scopes: ["tenant:tenant-a"] } }] };

test("audit creates bounded event with UTC time, correlation and verified context", async () => {
  const { audit } = makeServices();
  const event = await audit.record({ correlationId: "corr-123", type: "authorization", identity, action: "tool.execute", outcome: "allowed", reasonCode: "POLICY_ALLOW", metadata: { authorizationReason: "POLICY_ALLOW", prompt: "private prompt", toolOutcome: "authorized", executionCode: "password=hidden" } });
  assert.equal(event.occurredAt, "2026-12-01T12:00:00.000Z");
  assert.equal(event.correlationId, "corr-123");
  assert.equal(event.tenantId, "tenant-a");
  assert.deepEqual(event.metadata, { authorizationReason: "POLICY_ALLOW", toolOutcome: "authorized", executionCode: "[REDACTED]" });
  assert.equal(JSON.stringify(event).includes("private prompt"), false);
  assert.equal(JSON.stringify(event).includes("password=hidden"), false);
});
test("audit rejects invalid identifiers and fabricated identity", async () => {
  const { audit } = makeServices();
  await assert.rejects(() => audit.record({ correlationId: "bad id", type: "authorization", action: "read", outcome: "denied", reasonCode: "NO" }), (e: unknown) => e instanceof Error && e.name === "AuditError");
  await assert.rejects(() => audit.record({ correlationId: "corr", type: "authorization", identity: { ...identity }, action: "read", outcome: "denied", reasonCode: "NO" }), (e: unknown) => e instanceof Error && e.name === "AuditError");
});
test("audit persistence failures are surfaced without leaking driver messages", async () => {
  const audit = new SecurityAuditService({ async append() { throw new Error("password=secret"); } });
  await assert.rejects(() => audit.record({ correlationId: "corr", type: "authorization", action: "read", outcome: "denied", reasonCode: "NO" }), (e: unknown) => e instanceof Error && e.message.includes("could not be persisted") && !e.message.includes("secret"));
});
test("PostgreSQL audit repository uses parameterized append and exposes no update/delete API", async () => {
  let statement = ""; let values: readonly unknown[] = [];
  const repo = new PostgresAuditEventRepository({ async query<T>(sql: string, params: readonly unknown[] = []): Promise<SqlQueryResult<T>> { statement = sql; values = params; return { rows: [], rowCount: 1 }; } });
  const { audit } = makeServices(); const event = await audit.record({ correlationId: "corr-2", type: "authorization", action: "read", outcome: "denied", reasonCode: "POLICY_DENY" });
  await repo.append(event);
  assert.match(statement, /VALUES \(\$1/); assert.equal(values[0], event.eventId); assert.equal("update" in repo, false); assert.equal("delete" in repo, false);
});
test("Gateway audit adapter preserves correlation, identity, risk and approval linkage", async () => {
  const events: AuditEvent[] = []; const audit = new SecurityAuditService({ async append(event) { events.push(event); } });
  const sink = createToolGatewayAuditSink(audit);
  await sink({ toolId: definition.id, version: definition.version, permission: "status:read", outcome: "completed", reasonCode: "ALLOW_POLICY_MATCH", identity, correlationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", approvalId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", riskLevel: "high" });
  assert.equal(events[0].correlationId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  assert.equal(events[0].approvalId, events[0].correlationId); assert.equal(events[0].tenantId, "tenant-a"); assert.equal(events[0].riskLevel, "high");
});
test("canonical action hash ignores object insertion order and changes with operation arguments", () => {
  assert.equal(canonicalActionHash({ toolId: "tool.one", version: "1.0.0", action: "read", arguments: { a: 1, b: 2 } }), canonicalActionHash({ toolId: "tool.one", version: "1.0.0", action: "read", arguments: { b: 2, a: 1 } }));
  assert.notEqual(canonicalActionHash({ toolId: "tool.one", version: "1.0.0", action: "read", arguments: { a: 1 } }), canonicalActionHash({ toolId: "tool.one", version: "1.0.0", action: "read", arguments: { a: 2 } }));
  assert.throws(() => canonicalActionHash({ toolId: "tool.one", version: "1.0.0", action: "read", arguments: { bad: undefined } }), ApprovalError);
});
test("approval request is pending, high-risk bound, and expires after fifteen minutes by default", async () => {
  const { approvals, repository } = makeServices(); const challenge = await approvals.request({ identity, definition, arguments: args });
  assert.equal(challenge.approval.state, "pending"); assert.equal(Date.parse(challenge.approval.expiresAt) - Date.parse(challenge.approval.createdAt), 15 * 60_000);
  assert.equal(challenge.approval.argumentsHash, canonicalActionHash({ toolId: definition.id, version: definition.version, action: definition.action, arguments: args }));
  assert.equal(repository.records.get(challenge.approval.approvalId)?.nonceHash, hashApprovalNonce(challenge.nonce));
  await assert.rejects(() => approvals.request({ identity, definition: { ...definition, riskClassification: "low" }, arguments: args }), ApprovalError);
});
test("approval requires a distinct human, rejects self approval and consumes nonce once", async () => {
  const { approvals } = makeServices(); const challenge = await approvals.request({ identity, definition, arguments: args });
  await assert.rejects(() => approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: identity, decision: "approved" }), (e: unknown) => e instanceof ApprovalError && e.code === "SELF_APPROVAL");
  const serviceActor = resolveIdentityContext({ principal: { principalId: "service-reviewer", kind: "service", issuer: "host" }, tenant: { tenantId: "tenant-a" }, agent: { agentId: "review-agent", version: "1" }, session: { sessionId: "review-session", tenantId: "tenant-a", agentId: "review-agent" } });
  await assert.rejects(() => approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: serviceActor, decision: "approved" }), (e: unknown) => e instanceof ApprovalError && e.code === "APPROVER_NOT_ALLOWED");
  const accepted = await approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" });
  assert.equal(accepted.state, "approved"); assert.equal(accepted.approverId, "human-reviewer");
  await assert.rejects(() => approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" }), (e: unknown) => e instanceof ApprovalError && e.code === "INVALID_STATE");
});
test("approval rejection, expiration, invalid nonce and tenant mismatch fail closed", async () => {
  const { approvals } = makeServices(); const challenge = await approvals.request({ identity, definition, arguments: args });
  await assert.rejects(() => approvals.decide({ approvalId: challenge.approval.approvalId, nonce: "wrong", approver: reviewer, decision: "approved" }), (e: unknown) => e instanceof ApprovalError && e.code === "REPLAYED");
  const rejected = await approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "rejected" }); assert.equal(rejected.state, "rejected");
  await assert.rejects(() => approvals.request({ identity, definition, arguments: args, ttlMs: 60 * 60 * 1000 + 1 }), ApprovalError);
  await assert.rejects(() => approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: otherTenant, decision: "approved" }), ApprovalError);
});
test("human approver without explicit host authorization is denied", async () => {
  const repo = new MemoryApprovalRepository(); const audit = new SecurityAuditService({ async append() {} });
  const approvals = new ApprovalService(repo, audit, { id: () => "cccccccc-cccc-4ccc-8ccc-cccccccccccc", nonce: () => "auth-nonce" });
  const challenge = await approvals.request({ identity, definition, arguments: args });
  await assert.rejects(() => approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" }), (error: unknown) => error instanceof ApprovalError && error.code === "APPROVER_NOT_ALLOWED");
});
test("an approval cannot be consumed if the approval decision audit fails", async () => {
  const repo = new MemoryApprovalRepository(); let failAudit = false;
  const audit = new SecurityAuditService({ async append() { if (failAudit) throw new Error("write failed"); } });
  const approvals = new ApprovalService(repo, audit, { authorizeApprover: () => true });
  const challenge = await approvals.request({ identity, definition, arguments: args }); failAudit = true;
  await assert.rejects(() => approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" }));
  const stored = repo.records.get(challenge.approval.approvalId)!;
  assert.equal(stored.state, "approved"); assert.equal(stored.decisionAudited, false);
  await assert.rejects(() => approvals.consume({ approvalId: challenge.approval.approvalId, identity, definition, arguments: args, revalidateAuthorization: () => true }), ApprovalError);
});
test("expired pending approval transitions to expired and emits an audit event", async () => {
  const repo = new MemoryApprovalRepository(); const auditEventsBefore = auditEvents.length;
  let now = new Date("2026-12-01T12:00:00.000Z"); const audit = new SecurityAuditService({ async append(event) { auditEvents.push(event); } }, { clock: () => new Date(now), id: () => `x-${auditEvents.length}` });
  const approvals = new ApprovalService(repo, audit, { clock: () => new Date(now), id: () => "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", nonce: () => "expire-nonce", authorizeApprover: () => true });
  const challenge = await approvals.request({ identity, definition, arguments: args, ttlMs: 1 }); now = new Date(now.getTime() + 2);
  const expired = await approvals.expire({ approvalId: challenge.approval.approvalId, context: identity });
  assert.equal(expired.state, "expired"); assert.ok(auditEvents.length > auditEventsBefore);
});
test("approved but unconsumed approval expires instead of remaining reusable", async () => {
  const repo = new MemoryApprovalRepository(); let now = new Date("2026-12-01T12:00:00.000Z");
  const audit = new SecurityAuditService({ async append(event) { auditEvents.push(event); } }, { clock: () => new Date(now) });
  const approvals = new ApprovalService(repo, audit, { clock: () => new Date(now), id: () => "dddddddd-dddd-4ddd-8ddd-dddddddddddd", nonce: () => "short-lived", authorizeApprover: () => true });
  const challenge = await approvals.request({ identity, definition, arguments: args, ttlMs: 5 });
  await approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" });
  now = new Date(now.getTime() + 6);
  await assert.rejects(() => approvals.consume({ approvalId: challenge.approval.approvalId, identity, definition, arguments: args, revalidateAuthorization: () => true }), (error: unknown) => error instanceof ApprovalError && error.code === "EXPIRED");
  assert.equal(repo.records.get(challenge.approval.approvalId)?.state, "expired");
});
test("approval cannot be consumed when authorization is revoked, action changes, or tenant differs", async () => {
  const { approvals } = makeServices(); const challenge = await approvals.request({ identity, definition, arguments: args });
  await approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" });
  await assert.rejects(() => approvals.consume({ approvalId: challenge.approval.approvalId, identity, definition, arguments: args, revalidateAuthorization: () => false }), (e: unknown) => e instanceof ApprovalError && e.code === "ACTION_MISMATCH");
  await assert.rejects(() => approvals.consume({ approvalId: challenge.approval.approvalId, identity, definition, arguments: { reportId: "changed" }, revalidateAuthorization: () => true }), (e: unknown) => e instanceof ApprovalError && e.code === "REPLAYED");
  await assert.rejects(() => approvals.consume({ approvalId: challenge.approval.approvalId, identity: otherTenant, definition, arguments: args, revalidateAuthorization: () => true }), (e: unknown) => e instanceof ApprovalError && e.code === "REPLAYED");
});
test("approval consumption rejects a different tool or version", async () => {
  const { approvals } = makeServices(); const challenge = await approvals.request({ identity, definition, arguments: args });
  await approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" });
  await assert.rejects(() => approvals.consume({ approvalId: challenge.approval.approvalId, identity, definition: { ...definition, id: "report.other.preview" }, arguments: args, revalidateAuthorization: () => true }), (e: unknown) => e instanceof ApprovalError && e.code === "REPLAYED");
  await assert.rejects(() => approvals.consume({ approvalId: challenge.approval.approvalId, identity, definition: { ...definition, version: "2.0.0" }, arguments: args, revalidateAuthorization: () => true }), (e: unknown) => e instanceof ApprovalError && e.code === "REPLAYED");
});
test("only one concurrent approval consumption succeeds", async () => {
  const { approvals } = makeServices(); const challenge = await approvals.request({ identity, definition, arguments: args });
  await approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" });
  const consume = () => approvals.consume({ approvalId: challenge.approval.approvalId, identity, definition, arguments: args, revalidateAuthorization: () => true });
  const outcomes = await Promise.allSettled([consume(), consume()]);
  assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
  assert.equal(outcomes.filter((outcome) => outcome.status === "rejected").length, 1);
});
test("PostgreSQL security composition wires durable audit, approvals and Gateway callbacks", () => {
  const database = { async query<T>(): Promise<SqlQueryResult<T>> { throw new Error("not connected"); }, async transaction<T>(_operation: (tx: SqlExecutor) => Promise<T>): Promise<T> { throw new Error("not connected"); } };
  const services = createPostgresSecurityServices({ database, contextProvider: () => identity, authorizationEngine: new AuthorizationEngine(policy), authorizeApprover: () => true });
  assert.equal(services.gatewayConfiguration.approvalService, services.approvalService);
  assert.equal(typeof services.gatewayConfiguration.auditSink, "function");
});
test("Postgres approval decisions and consumption are conditional parameterized transitions", async () => {
  const statements: string[] = []; const db = { async query<T>(sql: string, _values?: readonly unknown[]): Promise<SqlQueryResult<T>> { statements.push(sql); return { rows: [], rowCount: 0 }; }, async transaction<T>(operation: (tx: SqlExecutor) => Promise<T>) { return operation(this); } };
  const repo = new PostgresApprovalRepository(db);
  await repo.decide({ approvalId: "id", tenantId: "tenant-a", nonceHash: "hash", approverId: "reviewer", decision: "approved", decidedAt: new Date().toISOString() });
  await repo.consume({ approvalId: "id", identity, toolId: definition.id, toolVersion: definition.version, action: "read", argumentsHash: "hash", now: new Date().toISOString() });
  assert.match(statements[0], /state='pending'.*nonce_hash=\$6/s); assert.match(statements[1], /arguments_hash=\$8.*state='approved'/s);
});

test("Gateway refuses a high-risk tool without approval and never exposes host approval path to agent handle", async () => {
  let handlerCalled = false; const registry = new ToolRegistry(); const registration: ToolRegistration = { definition, handler: async () => { handlerCalled = true; return { ready: true }; } };
  registry.register(registration); const handle = registry.createGateway({ contextProvider: () => identity, authorizationEngine: new AuthorizationEngine(policy), auditSink: async () => {} });
  const denied = await handle.execute({ toolId: definition.id, version: definition.version, input: args });
  assert.equal(denied.status, "denied"); if (denied.status === "denied") assert.equal(denied.code, "APPROVAL_REQUIRED");
  assert.equal("executeWithApproval" in handle, false); assert.equal(handlerCalled, false);
});
test("Gateway executes high-risk read-only tool only with exact, approved action and current authorization", async () => {
  const { approvals, audit } = makeServices(); const challenge = await approvals.request({ identity, definition, arguments: args });
  await approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" });
  let called = false; const registry = new ToolRegistry(); registry.register({ definition, handler: async () => { called = true; return { ready: true }; } });
  const gateway = registry.createTrustedGateway({ contextProvider: () => identity, authorizationEngine: new AuthorizationEngine(policy), auditSink: async () => {}, approvalService: approvals }) as unknown as { executeWithApproval(request: unknown, id: string): Promise<{ status: string }> };
  const result = await gateway.executeWithApproval({ toolId: definition.id, version: definition.version, input: args }, challenge.approval.approvalId);
  assert.equal(result.status, "success"); assert.equal(called, true);
  const replay = await gateway.executeWithApproval({ toolId: definition.id, version: definition.version, input: args }, challenge.approval.approvalId);
  assert.equal(replay.status, "denied"); assert.equal(auditEvents.some((event) => event.eventType === "approval_approved"), true);
});
test("authorization denial takes precedence over a valid approval", async () => {
  const { approvals } = makeServices(); const challenge = await approvals.request({ identity, definition, arguments: args });
  await approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" });
  let called = false; const registry = new ToolRegistry(); registry.register({ definition, handler: async () => { called = true; return { ready: true }; } });
  const deniedPolicy = { ...policy, rules: [] };
  const gateway = registry.createTrustedGateway({ contextProvider: () => identity, authorizationEngine: new AuthorizationEngine(deniedPolicy), auditSink: async () => {}, approvalService: approvals }) as unknown as { executeWithApproval(request: unknown, id: string): Promise<{ status: string }> };
  const result = await gateway.executeWithApproval({ toolId: definition.id, version: definition.version, input: args }, challenge.approval.approvalId);
  assert.equal(result.status, "denied"); assert.equal(called, false);
});
test("Gateway denies expired approvals without invoking the handler", async () => {
  const repo = new MemoryApprovalRepository(); let now = new Date("2026-12-01T12:00:00.000Z");
  const audit = new SecurityAuditService({ async append(event) { auditEvents.push(event); } }, { clock: () => new Date(now) });
  const approvals = new ApprovalService(repo, audit, { clock: () => new Date(now), id: () => "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", nonce: () => "expires", authorizeApprover: () => true });
  const challenge = await approvals.request({ identity, definition, arguments: args, ttlMs: 10 });
  await approvals.decide({ approvalId: challenge.approval.approvalId, nonce: challenge.nonce, approver: reviewer, decision: "approved" }); now = new Date(now.getTime() + 11);
  let called = false; const registry = new ToolRegistry(); registry.register({ definition, handler: async () => { called = true; return { ready: true }; } });
  const gateway = registry.createTrustedGateway({ contextProvider: () => identity, authorizationEngine: new AuthorizationEngine(policy), auditSink: async () => {}, approvalService: approvals }) as unknown as { executeWithApproval(request: unknown, id: string): Promise<{ status: string }> };
  const result = await gateway.executeWithApproval({ toolId: definition.id, version: definition.version, input: args }, challenge.approval.approvalId);
  assert.equal(result.status, "denied"); assert.equal(called, false); assert.equal(repo.records.get(challenge.approval.approvalId)?.state, "expired");
});

test("migration runner contains bounded audit and approval schema with indexes", async () => {
  const { jarvisMigrations } = await import("../../src/persistence/migrations/index.ts"); let queries: string[] = [];
  const database = { async transaction<T>(operation: (executor: SqlExecutor) => Promise<T>): Promise<T> { return operation({ async query<U>(sql: string): Promise<SqlQueryResult<U>> { queries.push(sql); if (sql.startsWith("SELECT version")) return { rows: [], rowCount: 0 }; return { rows: [], rowCount: 0 }; } }); } };
  await (await import("../../src/persistence/migrations/runner.ts")).runMigrations(database, jarvisMigrations);
  assert.ok(queries.some((sql) => sql.includes("CREATE TABLE jarvis.audit_events")));
  assert.ok(queries.some((sql) => sql.includes("CREATE TABLE jarvis.approval_requests")));
  assert.ok(queries.some((sql) => sql.includes("CREATE INDEX audit_events_tenant_time_idx")));
  assert.ok(queries.some((sql) => sql.includes("CREATE INDEX approval_requests_tenant_state_expiry_idx")));
});
