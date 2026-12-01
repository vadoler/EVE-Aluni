import { propagateIdentityContext } from "../identity/resolve.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import type { PostgresDatabase, SqlExecutor } from "../persistence/database.ts";
import type { KnowledgeChunk, KnowledgeDocument, KnowledgeRepository, KnowledgeSearchQuery, KnowledgeSearchRecord, KnowledgeSourceType } from "./contracts.ts";
import { KnowledgeError } from "./contracts.ts";

type DocumentRow = { id: string; tenant_id: string; title: string; source_type: KnowledgeSourceType; source_id: string; source_reference: string | null; content_reference: string | null; content_hash: string; status: KnowledgeDocument["status"]; created_at: Date | string; updated_at: Date | string; metadata: KnowledgeDocument["metadata"] | string };
type ChunkRow = { id: string; document_id: string; tenant_id: string; content: string; chunk_index: number; source_reference: string | null };
type SearchRow = ChunkRow & { document_title: string; source_type: KnowledgeSourceType; source_id: string; score: number | string };
function tenantOf(context: ResolvedIdentityContext): string {
  try { return propagateIdentityContext(context, (trusted) => trusted.tenant.tenantId); }
  catch { throw new KnowledgeError("INVALID_CONTEXT", "A verified tenant context is required for knowledge access."); }
}
function iso(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new KnowledgeError("PERSISTENCE_UNAVAILABLE", "Knowledge record has invalid timestamps.");
  return date.toISOString();
}
function parseMetadata(value: DocumentRow["metadata"]): KnowledgeDocument["metadata"] {
  try { return typeof value === "string" ? JSON.parse(value) as KnowledgeDocument["metadata"] : value; }
  catch { throw new KnowledgeError("PERSISTENCE_UNAVAILABLE", "Knowledge metadata could not be read."); }
}
function documentFromRow(row: DocumentRow): KnowledgeDocument {
  return Object.freeze({ id: row.id, tenantId: row.tenant_id, title: row.title,
    source: Object.freeze({ type: row.source_type, sourceId: row.source_id, reference: row.source_reference }),
    contentReference: row.content_reference, contentHash: row.content_hash, status: row.status,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), metadata: Object.freeze(parseMetadata(row.metadata)) });
}
function chunkFromRow(row: ChunkRow, sourceType: KnowledgeSourceType): KnowledgeChunk {
  return Object.freeze({ id: row.id, documentId: row.document_id, tenantId: row.tenant_id,
    content: row.content, index: row.chunk_index, sourceReference: row.source_reference,
    metadata: Object.freeze({ sourceType }) });
}

/** Tenant is always bound from the resolver-issued context, never from query/input data. */
export class PostgresKnowledgeRepository implements KnowledgeRepository {
  readonly #database: Pick<PostgresDatabase, "query" | "transaction">;
  constructor(database: Pick<PostgresDatabase, "query" | "transaction">) { this.#database = database; }

  async create(context: ResolvedIdentityContext, document: KnowledgeDocument, chunks: readonly KnowledgeChunk[]): Promise<void> {
    const tenantId = tenantOf(context);
    if (document.tenantId !== tenantId || chunks.some((chunk) => chunk.tenantId !== tenantId || chunk.documentId !== document.id)) {
      throw new KnowledgeError("INVALID_CONTEXT", "Knowledge tenant bindings are inconsistent.");
    }
    let duplicate = false;
    await this.#database.transaction(async (tx: SqlExecutor) => {
      const inserted = await tx.query<{ id: string }>(
        "INSERT INTO jarvis.knowledge_documents (id, tenant_id, title, source_type, source_id, source_reference, content_reference, content_hash, status, created_at, updated_at, metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) ON CONFLICT (tenant_id, content_hash) DO NOTHING RETURNING id",
        [document.id, tenantId, document.title, document.source.type, document.source.sourceId, document.source.reference,
          document.contentReference, document.contentHash, document.status, document.createdAt, document.updatedAt, JSON.stringify(document.metadata)],
      );
      if (inserted.rowCount === 0) { duplicate = true; return; }
      for (const chunk of chunks) {
        await tx.query(
          "INSERT INTO jarvis.knowledge_chunks (id, document_id, tenant_id, content, chunk_index, source_reference, metadata) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)",
          [chunk.id, chunk.documentId, tenantId, chunk.content, chunk.index, chunk.sourceReference, JSON.stringify(chunk.metadata)],
        );
      }
    });
    if (duplicate) throw new KnowledgeError("DUPLICATE_DOCUMENT", "A document with this tenant and content hash already exists.");
  }

  async getDocument(context: ResolvedIdentityContext, documentId: string): Promise<KnowledgeDocument | null> {
    const tenantId = tenantOf(context);
    const result = await this.#database.query<DocumentRow>(
      "SELECT id, tenant_id, title, source_type, source_id, source_reference, content_reference, content_hash, status, created_at, updated_at, metadata FROM jarvis.knowledge_documents WHERE tenant_id=$1 AND id=$2 LIMIT 1",
      [tenantId, documentId],
    );
    return result.rows[0] ? documentFromRow(result.rows[0]) : null;
  }

  async getChunks(context: ResolvedIdentityContext, documentId: string): Promise<readonly KnowledgeChunk[]> {
    const tenantId = tenantOf(context);
    const [doc, result] = await Promise.all([
      this.#database.query<{ source_type: KnowledgeSourceType }>("SELECT source_type FROM jarvis.knowledge_documents WHERE tenant_id=$1 AND id=$2 AND status='active' LIMIT 1", [tenantId, documentId]),
      this.#database.query<ChunkRow>("SELECT id, document_id, tenant_id, content, chunk_index, source_reference FROM jarvis.knowledge_chunks WHERE tenant_id=$1 AND document_id=$2 ORDER BY chunk_index ASC", [tenantId, documentId]),
    ]);
    if (!doc.rows[0]) return Object.freeze([]);
    return Object.freeze(result.rows.map((row) => chunkFromRow(row, doc.rows[0].source_type)));
  }

  async search(context: ResolvedIdentityContext, input: KnowledgeSearchQuery): Promise<readonly KnowledgeSearchRecord[]> {
    const tenantId = tenantOf(context);
    const result = await this.#database.query<SearchRow>(
      "SELECT c.id, c.document_id, c.tenant_id, c.content, c.chunk_index, c.source_reference, d.title AS document_title, d.source_type, d.source_id, ts_rank(to_tsvector('simple', c.content), plainto_tsquery('simple', $2)) AS score FROM jarvis.knowledge_chunks c JOIN jarvis.knowledge_documents d ON d.tenant_id=c.tenant_id AND d.id=c.document_id WHERE c.tenant_id=$1 AND d.status='active' AND to_tsvector('simple', c.content) @@ plainto_tsquery('simple', $2) ORDER BY score DESC, d.updated_at DESC, c.document_id ASC, c.chunk_index ASC LIMIT $3",
      [tenantId, input.query, input.limit ?? 5],
    );
    return Object.freeze(result.rows.map((row) => Object.freeze({
      tenantId: row.tenant_id,
      citation: Object.freeze({ citationId: `cite:${row.document_id}:${row.id}`, documentId: row.document_id,
        documentTitle: row.document_title, chunkId: row.id, chunkIndex: row.chunk_index,
        sourceType: row.source_type, sourceId: row.source_id, sourceReference: row.source_reference }),
      content: row.content, score: Number(row.score),
    })));
  }

  async deactivate(context: ResolvedIdentityContext, documentId: string, updatedAt: string): Promise<boolean> {
    const tenantId = tenantOf(context);
    return this.#database.transaction(async (tx: SqlExecutor) => {
      const updated = await tx.query<{ id: string }>("UPDATE jarvis.knowledge_documents SET status='archived', updated_at=$3 WHERE tenant_id=$1 AND id=$2 AND status='active' RETURNING id", [tenantId, documentId, updatedAt]);
      if (updated.rowCount === 0) return false;
      await tx.query("DELETE FROM jarvis.knowledge_chunks WHERE tenant_id=$1 AND document_id=$2", [tenantId, documentId]);
      return true;
    });
  }
}
