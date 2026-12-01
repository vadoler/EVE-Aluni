import { propagateIdentityContext } from "../identity/resolve.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import type { PostgresDatabase } from "../persistence/database.ts";
import { MemoryError, type MemoryCategory, type MemoryMetadata, type MemoryRecord, type MemoryRepository, type MemorySearchQuery, type MemorySearchRow, type MemorySourceType, type MemoryStatus } from "./contracts.ts";

type DbRow = { id: string; tenant_id: string; category: MemoryCategory; content: string; content_hash: string; status: MemoryStatus; source_type: MemorySourceType; source_reference: string | null; created_at: Date | string; updated_at: Date | string; expires_at: Date | string | null; priority: number; metadata: MemoryMetadata | string };
type SearchRow = DbRow & { score: number | string };
function tenant(context: ResolvedIdentityContext): string { try { return propagateIdentityContext(context, (verified) => verified.tenant.tenantId); } catch { throw new MemoryError("INVALID_CONTEXT", "Verified tenant context is required for memory access."); } }
function timestamp(value: Date | string): string { const parsed = value instanceof Date ? value : new Date(value); if (!Number.isFinite(parsed.getTime())) throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory record contains an invalid timestamp."); return parsed.toISOString(); }
function parseMetadata(value: DbRow["metadata"]): MemoryMetadata { try { return typeof value === "string" ? JSON.parse(value) as MemoryMetadata : value; } catch { throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory metadata could not be read."); } }
function record(row: DbRow): MemoryRecord { return Object.freeze({ id: row.id, tenantId: row.tenant_id, category: row.category, content: row.content, contentHash: row.content_hash.trim(), status: row.status, source: Object.freeze({ type: row.source_type, reference: row.source_reference }), createdAt: timestamp(row.created_at), updatedAt: timestamp(row.updated_at), expiresAt: row.expires_at === null ? null : timestamp(row.expires_at), priority: row.priority, metadata: Object.freeze(parseMetadata(row.metadata)) }); }
const columns = "id,tenant_id,category,content,content_hash,status,source_type,source_reference,created_at,updated_at,expires_at,priority,metadata";

/** All SQL predicates derive tenant_id from a resolver-issued context. */
export class PostgresMemoryRepository implements MemoryRepository {
  readonly #database: Pick<PostgresDatabase, "query" | "transaction">;
  constructor(database: Pick<PostgresDatabase, "query" | "transaction">) { this.#database = database; }

  async create(context: ResolvedIdentityContext, item: MemoryRecord): Promise<void> {
    const tenantId = tenant(context);
    if (item.tenantId !== tenantId) throw new MemoryError("INVALID_CONTEXT", "Memory tenant binding is inconsistent.");
    let duplicate = false;
    try {
      await this.#database.transaction(async (tx) => {
        const result = await tx.query<{ id: string }>("INSERT INTO jarvis.memory_records (id,tenant_id,category,content,content_hash,status,source_type,source_reference,created_at,updated_at,expires_at,priority,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb) ON CONFLICT (tenant_id,category,content_hash) DO NOTHING RETURNING id", [item.id, tenantId, item.category, item.content, item.contentHash, item.status, item.source.type, item.source.reference, item.createdAt, item.updatedAt, item.expiresAt, item.priority, JSON.stringify(item.metadata)]);
        duplicate = result.rowCount === 0;
      });
    } catch { throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory could not be persisted."); }
    if (duplicate) throw new MemoryError("DUPLICATE_MEMORY", "An equivalent memory already exists for this tenant and category.");
  }

  async get(context: ResolvedIdentityContext, id: string): Promise<MemoryRecord | null> {
    const tenantId = tenant(context);
    try { const result = await this.#database.query<DbRow>(`SELECT ${columns} FROM jarvis.memory_records WHERE tenant_id=$1 AND id=$2 LIMIT 1`, [tenantId, id]); return result.rows[0] ? record(result.rows[0]) : null; }
    catch (error) { if (error instanceof MemoryError) throw error; throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory could not be loaded."); }
  }

  async update(context: ResolvedIdentityContext, item: MemoryRecord): Promise<boolean> {
    const tenantId = tenant(context);
    if (item.tenantId !== tenantId) throw new MemoryError("INVALID_CONTEXT", "Memory tenant binding is inconsistent.");
    try {
      const duplicate = await this.#database.query<{ id: string }>("SELECT id FROM jarvis.memory_records WHERE tenant_id=$1 AND category=$2 AND content_hash=$3 AND id<>$4 LIMIT 1", [tenantId, item.category, item.contentHash, item.id]);
      if (duplicate.rows.length) throw new MemoryError("DUPLICATE_MEMORY", "An equivalent memory already exists for this tenant and category.");
      const updated = await this.#database.query<{ id: string }>("UPDATE jarvis.memory_records SET content=$4,content_hash=$5,updated_at=$6,expires_at=$7,priority=$8,metadata=$9::jsonb WHERE tenant_id=$1 AND id=$2 AND category=$3 AND status='active' AND expires_at>$6 RETURNING id", [tenantId, item.id, item.category, item.content, item.contentHash, item.updatedAt, item.expiresAt, item.priority, JSON.stringify(item.metadata)]);
      return updated.rowCount !== 0;
    } catch (error) { if (error instanceof MemoryError) throw error; throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory could not be updated."); }
  }

  async archive(context: ResolvedIdentityContext, id: string, updatedAt: string): Promise<boolean> {
    const tenantId = tenant(context);
    try { const result = await this.#database.query<{ id: string }>("UPDATE jarvis.memory_records SET status='archived',updated_at=$3 WHERE tenant_id=$1 AND id=$2 AND status='active' RETURNING id", [tenantId, id, updatedAt]); return result.rowCount !== 0; }
    catch { throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory could not be archived."); }
  }

  async expireDue(context: ResolvedIdentityContext, now: string): Promise<number> {
    const tenantId = tenant(context);
    try { const result = await this.#database.query<{ id: string }>("UPDATE jarvis.memory_records SET status='expired',updated_at=$2 WHERE tenant_id=$1 AND status='active' AND expires_at<=$2 RETURNING id", [tenantId, now]); return result.rowCount ?? result.rows.length; }
    catch { throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Expired memory could not be updated."); }
  }

  async search(context: ResolvedIdentityContext, input: MemorySearchQuery, now: string): Promise<readonly MemorySearchRow[]> {
    const tenantId = tenant(context); const categories = input.categories?.length ? input.categories : null;
    try {
      const result = await this.#database.query<SearchRow>(`SELECT ${columns}, ts_rank(to_tsvector('simple',content),plainto_tsquery('simple',$2)) + (priority * 0.01) AS score FROM jarvis.memory_records WHERE tenant_id=$1 AND status='active' AND (expires_at IS NULL OR expires_at>$3) AND to_tsvector('simple',content) @@ plainto_tsquery('simple',$2) AND ($4::text[] IS NULL OR category=ANY($4::text[])) ORDER BY score DESC,updated_at DESC,id ASC LIMIT $5`, [tenantId, input.query, now, categories, input.limit ?? 5]);
      return Object.freeze(result.rows.map((row) => Object.freeze({ ...record(row), tenantId: row.tenant_id, status: row.status, score: Number(row.score) })));
    } catch (error) { if (error instanceof MemoryError) throw error; throw new MemoryError("PERSISTENCE_UNAVAILABLE", "Memory search is unavailable."); }
  }
}
