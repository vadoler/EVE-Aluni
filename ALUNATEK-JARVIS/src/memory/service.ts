import { createHash, randomUUID } from "node:crypto";
import { propagateIdentityContext } from "../identity/resolve.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import type { AuditEventInput } from "../audit/contracts.ts";
import type { SecurityAuditService } from "../audit/service.ts";
import { MemoryError, type MemoryCategory, type MemoryCreateInput, type MemoryLifecyclePolicy, type MemoryMetadata, type MemoryRecord, type MemoryRepository, type MemorySearchQuery, type MemorySearchResponse, type MemorySearchResult, type MemorySourceType, type MemoryUpdateInput } from "./contracts.ts";

const categories = new Set<MemoryCategory>(["preference", "project_context", "workflow", "fact"]);
const sourceTypes = new Set<MemorySourceType>(["user_explicit", "host_context", "workflow_summary", "verified_fact"]);
const secretPatterns = [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i, /\b(?:api[_ -]?key|client[_ -]?secret|password|passwd|access[_ -]?token|refresh[_ -]?token)\s*[:=]\s*[^\s,;]{4,}/i, /\bBearer\s+[A-Za-z0-9._~+/-]{12,}/i, /\bAKIA[0-9A-Z]{16}\b/];
export const DEFAULT_MEMORY_POLICY: MemoryLifecyclePolicy = Object.freeze({ ttlDaysByCategory: Object.freeze({ preference: 180, project_context: 90, workflow: 30, fact: 90 }), maxTtlDays: 365, maxContentCodepoints: 2_000, maxResults: 8, allowNeverExpire: false });
function trusted(context: ResolvedIdentityContext): ResolvedIdentityContext { try { return propagateIdentityContext(context, (value) => value); } catch { throw new MemoryError("INVALID_CONTEXT", "A resolver-issued tenant context is required for memory access."); } }
function plain(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype; }
function normalize(value: string): string { return value.replace(/\r\n?/g, "\n").normalize("NFC").replace(/[ \t]+/g, " ").trim(); }
function validDate(value: string): number { const time = Date.parse(value); if (!Number.isFinite(time) || new Date(time).toISOString() !== value) throw new MemoryError("INVALID_INPUT", "Memory expiry must be a canonical UTC timestamp."); return time; }
function metadata(value: unknown): MemoryMetadata {
  if (value === undefined) return Object.freeze({});
  if (!plain(value) || Object.keys(value).some((key) => key !== "label" && key !== "tags")) throw new MemoryError("INVALID_METADATA", "Memory metadata contains unsupported fields.");
  const result: { label?: string; tags?: readonly string[] } = {};
  if (value.label !== undefined) { if (typeof value.label !== "string" || !value.label.trim() || value.label.length > 64 || /[\u0000-\u001f\u007f]/.test(value.label)) throw new MemoryError("INVALID_METADATA", "Memory label is invalid."); result.label = value.label.trim().normalize("NFC"); }
  if (value.tags !== undefined) { if (!Array.isArray(value.tags) || value.tags.length > 8 || value.tags.some((tag) => typeof tag !== "string" || !tag.trim() || tag.length > 32 || /[\u0000-\u001f\u007f]/.test(tag))) throw new MemoryError("INVALID_METADATA", "Memory tags are invalid."); result.tags = Object.freeze(value.tags.map((tag: string) => tag.trim().normalize("NFC"))); }
  if ([result.label, ...(result.tags ?? [])].some((text) => text !== undefined && secretPatterns.some((pattern) => pattern.test(text)))) throw new MemoryError("SECRET_LIKE_CONTENT", "Memory metadata appears to contain a secret or credential.");
  return Object.freeze(result);
}
function safeContent(value: unknown, max: number): string {
  if (typeof value !== "string") throw new MemoryError("INVALID_INPUT", "Memory content must be text.");
  const content = normalize(value);
  if (!content) throw new MemoryError("INVALID_INPUT", "Memory content cannot be empty.");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(content)) throw new MemoryError("INVALID_INPUT", "Memory content contains unsupported control characters.");
  if (Array.from(content).length > max) throw new MemoryError("CONTENT_TOO_LARGE", "Memory content exceeds the configured limit.");
  if (secretPatterns.some((pattern) => pattern.test(content))) throw new MemoryError("SECRET_LIKE_CONTENT", "Memory content appears to contain a secret or credential.");
  return content;
}
function iso(clock: () => Date): string { const date = clock(); if (!Number.isFinite(date.getTime())) throw new MemoryError("INVALID_INPUT", "Memory clock returned an invalid timestamp."); return date.toISOString(); }

export class MemoryService {
  readonly #repository: MemoryRepository; readonly #audit: SecurityAuditService; readonly #policy: MemoryLifecyclePolicy;
  readonly #clock: () => Date; readonly #id: () => string; readonly #correlationId: () => string;
  constructor(repository: MemoryRepository, audit: SecurityAuditService, options: { policy?: MemoryLifecyclePolicy; clock?: () => Date; id?: () => string; correlationId?: () => string } = {}) {
    this.#repository = repository; this.#audit = audit; this.#policy = options.policy ?? DEFAULT_MEMORY_POLICY; this.#clock = options.clock ?? (() => new Date()); this.#id = options.id ?? randomUUID; this.#correlationId = options.correlationId ?? randomUUID;
    if (!Number.isInteger(this.#policy.maxContentCodepoints) || this.#policy.maxContentCodepoints < 1 || !Number.isInteger(this.#policy.maxResults) || this.#policy.maxResults < 1 || this.#policy.maxResults > 8 || !Number.isInteger(this.#policy.maxTtlDays) || this.#policy.maxTtlDays < 1 || typeof this.#policy.allowNeverExpire !== "boolean" || Object.values(this.#policy.ttlDaysByCategory).some((days) => days === null ? !this.#policy.allowNeverExpire : !Number.isInteger(days) || days < 1 || days > this.#policy.maxTtlDays)) throw new MemoryError("INVALID_INPUT", "Memory lifecycle policy is invalid.");
  }

  async create(context: ResolvedIdentityContext, input: unknown): Promise<MemoryRecord> {
    const identity = trusted(context); const now = iso(this.#clock);
    if (!plain(input) || Object.keys(input).some((key) => !["category", "content", "source", "expiresAt", "priority", "metadata"].includes(key)) || !categories.has(input.category as MemoryCategory) || !plain(input.source) || Object.keys(input.source).some((key) => key !== "type" && key !== "reference") || !sourceTypes.has(input.source.type as MemorySourceType)) throw new MemoryError("INVALID_INPUT", "Memory create input is invalid.");
    const content = safeContent(input.content, this.#policy.maxContentCodepoints); const category = input.category as MemoryCategory;
    const sourceReference = input.source.reference;
    if (sourceReference !== undefined && sourceReference !== null && (typeof sourceReference !== "string" || sourceReference.length > 256 || /[\u0000-\u001f\u007f]/.test(sourceReference))) throw new MemoryError("INVALID_INPUT", "Memory source reference is invalid.");
    if (typeof sourceReference === "string" && secretPatterns.some((pattern) => pattern.test(sourceReference))) throw new MemoryError("SECRET_LIKE_CONTENT", "Memory source reference appears to contain a secret.");
    const priority = input.priority === undefined ? 0 : input.priority; if (typeof priority !== "number" || !Number.isInteger(priority) || priority < 0 || priority > 5) throw new MemoryError("INVALID_INPUT", "Memory priority must be an integer from 0 to 5.");
    const categoryTtl = this.#policy.ttlDaysByCategory[category];
    const expiresAt: string | null = input.expiresAt === undefined ? (categoryTtl === null ? null : new Date(Date.parse(now) + categoryTtl * 86_400_000).toISOString()) : input.expiresAt as string | null;
    if (expiresAt === null) { if (!this.#policy.allowNeverExpire) throw new MemoryError("INVALID_INPUT", "This memory policy requires an expiry date."); }
    else {
      if (typeof expiresAt !== "string") throw new MemoryError("INVALID_INPUT", "Memory expiry must be a timestamp or null.");
      const expiry = validDate(expiresAt); const current = Date.parse(now);
      if (expiry <= current || expiry > current + this.#policy.maxTtlDays * 86_400_000) throw new MemoryError("INVALID_INPUT", "Memory expiry must be in the future and within the maximum retention period.");
    }
    const record: MemoryRecord = Object.freeze({ id: this.#id(), tenantId: identity.tenant.tenantId, category, content, contentHash: createHash("sha256").update(content, "utf8").digest("hex"), status: "active", source: Object.freeze({ type: input.source.type as MemorySourceType, reference: typeof sourceReference === "string" ? sourceReference.trim() : null }), createdAt: now, updatedAt: now, expiresAt, priority, metadata: metadata(input.metadata) });
    await this.#auditMutation(identity, "create", category);
    try { await this.#repository.create(identity, record); } catch (error) { if (error instanceof MemoryError) throw error; if (error instanceof Error && error.message === "duplicate") throw new MemoryError("DUPLICATE_MEMORY", "An equivalent active memory already exists for this tenant and category."); throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory could not be persisted."); }
    await this.#auditMutation(identity, "create_completed", category, "completed"); return record;
  }

  async update(context: ResolvedIdentityContext, id: string, input: unknown): Promise<MemoryRecord> {
    const identity = trusted(context); this.#validateId(id); const existing = await this.#getActive(identity, id);
    if (!plain(input) || Object.keys(input).length === 0 || Object.keys(input).some((key) => !["content", "expiresAt", "priority", "metadata"].includes(key))) throw new MemoryError("INVALID_INPUT", "Memory update input is invalid.");
    const now = iso(this.#clock); const content = input.content === undefined ? existing.content : safeContent(input.content, this.#policy.maxContentCodepoints);
    const expiresAt = input.expiresAt === undefined ? existing.expiresAt : input.expiresAt; if (expiresAt === null) { if (!this.#policy.allowNeverExpire) throw new MemoryError("INVALID_INPUT", "This memory policy requires an expiry date."); } else { if (typeof expiresAt !== "string") throw new MemoryError("INVALID_INPUT", "Memory expiry must be a timestamp or null."); const expiry = validDate(expiresAt); if (expiry <= Date.parse(now) || expiry > Date.parse(existing.createdAt) + this.#policy.maxTtlDays * 86_400_000) throw new MemoryError("INVALID_INPUT", "Memory expiry must remain future-dated and within the maximum retention period."); }
    const priority = input.priority === undefined ? existing.priority : input.priority; if (typeof priority !== "number" || !Number.isInteger(priority) || priority < 0 || priority > 5) throw new MemoryError("INVALID_INPUT", "Memory priority must be an integer from 0 to 5.");
    const updated: MemoryRecord = Object.freeze({ ...existing, content, contentHash: createHash("sha256").update(content, "utf8").digest("hex"), updatedAt: now, expiresAt, priority, metadata: input.metadata === undefined ? existing.metadata : metadata(input.metadata) });
    await this.#auditMutation(identity, "update", existing.category);
    try { if (!await this.#repository.update(identity, updated)) throw new MemoryError("MEMORY_NOT_FOUND", "Active memory was not found."); } catch (error) { if (error instanceof MemoryError) throw error; throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory could not be updated."); }
    await this.#auditMutation(identity, "update_completed", existing.category, "completed"); return updated;
  }

  async get(context: ResolvedIdentityContext, id: string): Promise<MemoryRecord> {
    const identity = trusted(context); this.#validateId(id);
    return this.#getActive(identity, id);
  }

  async archive(context: ResolvedIdentityContext, id: string): Promise<boolean> {
    const identity = trusted(context); this.#validateId(id); const now = iso(this.#clock); await this.#auditMutation(identity, "archive", "unknown");
    try { const archived = await this.#repository.archive(identity, id, now); await this.#auditMutation(identity, "archive_completed", "unknown", "completed"); return archived; } catch (error) { if (error instanceof MemoryError) throw error; throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory could not be archived."); }
  }

  async expireDue(context: ResolvedIdentityContext): Promise<number> {
    const identity = trusted(context); const now = iso(this.#clock);
    try { return await this.#repository.expireDue(identity, now); } catch { throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Expired memory records could not be updated."); }
  }

  async search(context: ResolvedIdentityContext, input: unknown): Promise<MemorySearchResponse> {
    const identity = trusted(context);
    if (!plain(input) || Object.keys(input).some((key) => !["query", "categories", "limit"].includes(key)) || typeof input.query !== "string") throw new MemoryError("QUERY_INVALID", "Memory search input is invalid.");
    const query = normalize(input.query); if (!query || Array.from(query).length > 256 || /[\u0000-\u001f\u007f]/.test(query)) throw new MemoryError("QUERY_INVALID", "Memory search query must contain 1 to 256 safe characters.");
    const categoriesFilter = input.categories;
    if (categoriesFilter !== undefined && (!Array.isArray(categoriesFilter) || categoriesFilter.length > categories.size || categoriesFilter.some((category) => !categories.has(category)))) throw new MemoryError("INVALID_INPUT", "Memory categories filter is invalid.");
    const limit = input.limit === undefined ? 5 : input.limit; if (!Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > Math.min(8, this.#policy.maxResults)) throw new MemoryError("RESULT_LIMIT_INVALID", "Memory search limit exceeds the configured maximum.");
    const now = iso(this.#clock); let rows;
    try { rows = await this.#repository.search(identity, { query, categories: categoriesFilter as readonly MemoryCategory[] | undefined, limit: limit as number }, now); } catch { throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory search is unavailable."); }
    const results: MemorySearchResult[] = [];
    for (const row of rows.slice(0, limit as number)) {
      if (row.tenantId !== identity.tenant.tenantId || row.status !== "active" || (row.expiresAt !== null && Date.parse(row.expiresAt) <= Date.parse(now)) || !Number.isFinite(row.score) || row.score < 0) throw new MemoryError("INVALID_CONTEXT", "Memory repository returned an out-of-scope or invalid record.");
      results.push(Object.freeze({ id: row.id, category: row.category, content: row.content, source: row.source, createdAt: row.createdAt, updatedAt: row.updatedAt, expiresAt: row.expiresAt, priority: row.priority, metadata: row.metadata, score: row.score }));
    }
    return Object.freeze({ query, results: Object.freeze(results) });
  }

  async #getActive(identity: ResolvedIdentityContext, id: string): Promise<MemoryRecord> {
    try { const record = await this.#repository.get(identity, id); if (!record || record.tenantId !== identity.tenant.tenantId || record.status !== "active" || (record.expiresAt !== null && Date.parse(record.expiresAt) <= Date.parse(iso(this.#clock)))) throw new MemoryError("MEMORY_NOT_FOUND", "Active memory was not found."); return record; } catch (error) { if (error instanceof MemoryError) throw error; throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory could not be loaded."); }
  }
  #validateId(id: string): void { if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new MemoryError("INVALID_INPUT", "Memory ID is invalid."); }
  async #auditMutation(identity: ResolvedIdentityContext, operation: string, category: string, outcome: "started" | "completed" = "started"): Promise<void> {
    const input: AuditEventInput = { correlationId: this.#correlationId(), type: "execution", identity, action: `memory.${operation}`, outcome, reasonCode: outcome === "started" ? "MEMORY_MUTATION_STARTED" : "MEMORY_MUTATION_COMPLETED", riskLevel: "low", metadata: { executionCode: `${operation}:${category}` } };
    try { await this.#audit.record(input); } catch { throw new MemoryError("AUDIT_UNAVAILABLE", "Memory mutation requires an available audit service."); }
  }
}
