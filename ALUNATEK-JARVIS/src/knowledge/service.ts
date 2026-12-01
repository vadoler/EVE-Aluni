import { createHash, randomUUID } from "node:crypto";
import { propagateIdentityContext } from "../identity/resolve.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import type { KnowledgeChunk, KnowledgeDocument, KnowledgeIngestInput, KnowledgeMetadata, KnowledgeRepository, KnowledgeSearchQuery, KnowledgeSearchResponse, KnowledgeSourceType } from "./contracts.ts";
import { KnowledgeError } from "./contracts.ts";

const allowedMetadataKeys = new Set(["category", "language", "tags"]);
const sourceTypes = new Set<KnowledgeSourceType>(["user_provided", "url_reference", "file_reference", "internal_reference"]);
const MAX_DOCUMENT_CODEPOINTS = 100_000;
const MAX_CHUNK_CODEPOINTS = 1_000;
const CHUNK_OVERLAP = 120;
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
  /\b(?:api[_ -]?key|client[_ -]?secret|password|passwd|access[_ -]?token|refresh[_ -]?token)\s*[:=]\s*[^\s,;]{4,}/i,
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}/i,
  /\bAKIA[0-9A-Z]{16}\b/,
];

function trustedIdentity(context: ResolvedIdentityContext): ResolvedIdentityContext {
  try { return propagateIdentityContext(context, (trusted) => trusted); }
  catch { throw new KnowledgeError("INVALID_CONTEXT", "A resolver-issued tenant context is required."); }
}
function plainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}
function normalizeText(value: string): string {
  return value.replace(/\r\n?/g, "\n").normalize("NFC").trim();
}
function validateMetadata(value: unknown): KnowledgeMetadata {
  if (value === undefined) return Object.freeze({});
  if (!plainRecord(value) || Object.keys(value).some((key) => !allowedMetadataKeys.has(key))) {
    throw new KnowledgeError("INVALID_METADATA", "Knowledge metadata contains unsupported fields.");
  }
  const result: { category?: string; language?: string; tags?: readonly string[] } = {};
  if (value.category !== undefined) {
    if (typeof value.category !== "string" || !value.category.trim() || value.category.length > 64 || /[\u0000-\u001f\u007f]/.test(value.category)) throw new KnowledgeError("INVALID_METADATA", "Knowledge category is invalid.");
    result.category = value.category.trim();
  }
  if (value.language !== undefined) {
    if (typeof value.language !== "string" || !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(value.language)) throw new KnowledgeError("INVALID_METADATA", "Knowledge language is invalid.");
    result.language = value.language;
  }
  if (value.tags !== undefined) {
    if (!Array.isArray(value.tags) || value.tags.length > 12 || value.tags.some((tag) => typeof tag !== "string" || !tag.trim() || tag.length > 32 || /[\u0000-\u001f\u007f]/.test(tag))) throw new KnowledgeError("INVALID_METADATA", "Knowledge tags are invalid.");
    result.tags = Object.freeze(value.tags.map((tag: string) => tag.trim()));
  }
  if ([result.category, result.language, ...(result.tags ?? [])].some((item) => item !== undefined && secretPatterns.some((pattern) => pattern.test(item)))) {
    throw new KnowledgeError("SECRET_LIKE_CONTENT", "Knowledge metadata appears to contain a secret or credential.");
  }
  return Object.freeze(result);
}
function validateSource(value: unknown): KnowledgeIngestInput["source"] {
  if (!plainRecord(value) || Object.keys(value).some((key) => !["type", "sourceId", "reference"].includes(key)) ||
      typeof value.type !== "string" || !sourceTypes.has(value.type as KnowledgeSourceType) ||
      typeof value.sourceId !== "string" || !value.sourceId.trim() || value.sourceId.length > 256 || /[\u0000-\u001f\u007f]/.test(value.sourceId) ||
      (value.reference !== undefined && value.reference !== null && (typeof value.reference !== "string" || value.reference.length > 512 || /[\u0000-\u001f\u007f]/.test(value.reference)))) {
    throw new KnowledgeError("INVALID_INPUT", "Knowledge source is invalid.");
  }
  const reference = typeof value.reference === "string" ? value.reference.trim() : null;
  const sourceId = value.sourceId as string;
  if (secretPatterns.some((pattern) => pattern.test(sourceId)) || (reference && (/:\/\/[^/\s:@]+:[^/\s@]+@/.test(reference) || secretPatterns.some((pattern) => pattern.test(reference))))) throw new KnowledgeError("SECRET_LIKE_CONTENT", "Credentials are not allowed in knowledge source references.");
  return Object.freeze({ type: value.type as KnowledgeSourceType, sourceId: sourceId.trim(), reference });
}
function chunkText(text: string): readonly string[] {
  const characters = Array.from(text);
  const chunks: string[] = [];
  let start = 0;
  while (start < characters.length) {
    let end = Math.min(start + MAX_CHUNK_CODEPOINTS, characters.length);
    if (end < characters.length) {
      const minimumBoundary = start + Math.floor(MAX_CHUNK_CODEPOINTS * 0.65);
      for (let i = end; i > minimumBoundary; i -= 1) {
        if (/\s/u.test(characters[i - 1])) { end = i; break; }
      }
    }
    const chunk = characters.slice(start, end).join("").trim();
    if (chunk) chunks.push(chunk);
    if (end >= characters.length) break;
    start = Math.max(start + 1, end - CHUNK_OVERLAP);
  }
  return Object.freeze(chunks);
}
function validateIngestInput(value: unknown): KnowledgeIngestInput {
  if (!plainRecord(value) || Object.keys(value).some((key) => !["title", "source", "content", "contentReference", "metadata"].includes(key)) ||
      typeof value.title !== "string" || typeof value.content !== "string") {
    throw new KnowledgeError("INVALID_INPUT", "Knowledge document input is invalid.");
  }
  const title = value.title.trim().normalize("NFC");
  if (!title || title.length > 200 || /[\u0000-\u001f\u007f]/.test(title)) throw new KnowledgeError("INVALID_INPUT", "Knowledge document title is invalid.");
  if (secretPatterns.some((pattern) => pattern.test(title))) throw new KnowledgeError("SECRET_LIKE_CONTENT", "Knowledge title appears to contain a secret or credential.");
  const content = normalizeText(value.content);
  if (!content) throw new KnowledgeError("EMPTY_DOCUMENT", "Knowledge document content is empty.");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(content)) throw new KnowledgeError("INVALID_INPUT", "Knowledge content contains unsupported control characters.");
  const codepoints = Array.from(content).length;
  if (codepoints > MAX_DOCUMENT_CODEPOINTS) throw new KnowledgeError("DOCUMENT_TOO_LARGE", "Knowledge document exceeds the ingestion size limit.");
  if (secretPatterns.some((pattern) => pattern.test(content))) throw new KnowledgeError("SECRET_LIKE_CONTENT", "Content appears to contain a secret or credential and was rejected.");
  if (value.contentReference !== undefined && value.contentReference !== null && (typeof value.contentReference !== "string" || value.contentReference.length > 512 || /[\u0000-\u001f\u007f]/.test(value.contentReference))) throw new KnowledgeError("INVALID_INPUT", "Knowledge content reference is invalid.");
  const contentReference = typeof value.contentReference === "string" ? value.contentReference.trim() : null;
  if (contentReference && (/:\/\/[^/\s:@]+:[^/\s@]+@/.test(contentReference) || secretPatterns.some((pattern) => pattern.test(contentReference)))) throw new KnowledgeError("SECRET_LIKE_CONTENT", "Credentials are not allowed in knowledge content references.");
  return Object.freeze({ title, source: validateSource(value.source), content,
    contentReference, metadata: validateMetadata(value.metadata) });
}

export class KnowledgeService {
  readonly #repository: KnowledgeRepository;
  readonly #clock: () => Date;
  readonly #id: () => string;
  constructor(repository: KnowledgeRepository, options: { clock?: () => Date; id?: () => string } = {}) {
    this.#repository = repository; this.#clock = options.clock ?? (() => new Date()); this.#id = options.id ?? randomUUID;
  }

  async ingest(context: ResolvedIdentityContext, input: unknown): Promise<KnowledgeDocument> {
    const identity = trustedIdentity(context); const valid = validateIngestInput(input);
    const chunksText = chunkText(valid.content);
    if (chunksText.length === 0) throw new KnowledgeError("EMPTY_DOCUMENT", "Knowledge document contains no usable text.");
    const now = this.#clock();
    if (!Number.isFinite(now.getTime())) throw new KnowledgeError("INVALID_INPUT", "Knowledge timestamp is invalid.");
    const contentHash = createHash("sha256").update(valid.content, "utf8").digest("hex");
    const tenantId = identity.tenant.tenantId;
    const document: KnowledgeDocument = Object.freeze({ id: this.#id(), tenantId, title: valid.title,
      source: valid.source, contentReference: valid.contentReference ?? valid.source.reference,
      contentHash, status: "active", createdAt: now.toISOString(), updatedAt: now.toISOString(), metadata: valid.metadata ?? Object.freeze({}) });
    const chunks: KnowledgeChunk[] = chunksText.map((content, index) => Object.freeze({ id: this.#id(),
      documentId: document.id, tenantId, content, index, sourceReference: document.contentReference,
      metadata: Object.freeze({ sourceType: document.source.type }) }));
    try { await this.#repository.create(identity, document, Object.freeze(chunks)); }
    catch (error) {
      if (error instanceof KnowledgeError) throw error;
      if (error instanceof Error && "code" in error && (error as Error & { code?: string }).code === "DUPLICATE_DOCUMENT") {
        throw new KnowledgeError("DUPLICATE_DOCUMENT", "A document with identical normalized content already exists for this tenant.");
      }
      throw new KnowledgeError("PERSISTENCE_UNAVAILABLE", "Knowledge document could not be persisted.");
    }
    return document;
  }

  async getDocument(context: ResolvedIdentityContext, documentId: string): Promise<KnowledgeDocument> {
    const identity = trustedIdentity(context); validateId(documentId);
    try {
      const document = await this.#repository.getDocument(identity, documentId);
      if (!document || document.tenantId !== identity.tenant.tenantId || document.id !== documentId) throw new KnowledgeError("DOCUMENT_NOT_FOUND", "Knowledge document was not found for this tenant.");
      return document;
    } catch (error) { if (error instanceof KnowledgeError) throw error; throw new KnowledgeError("PERSISTENCE_UNAVAILABLE", "Knowledge document lookup failed."); }
  }

  async getChunks(context: ResolvedIdentityContext, documentId: string): Promise<readonly KnowledgeChunk[]> {
    const identity = trustedIdentity(context); validateId(documentId);
    try {
      const document = await this.#repository.getDocument(identity, documentId);
      if (!document || document.tenantId !== identity.tenant.tenantId || document.status !== "active") throw new KnowledgeError("DOCUMENT_NOT_FOUND", "Knowledge document was not found for this tenant.");
      const chunks = await this.#repository.getChunks(identity, documentId);
      if (chunks.some((chunk) => chunk.tenantId !== identity.tenant.tenantId || chunk.documentId !== documentId || Array.from(chunk.content).length > MAX_CHUNK_CODEPOINTS)) {
        throw new KnowledgeError("INVALID_CONTEXT", "Knowledge repository returned an invalid tenant or document binding.");
      }
      return chunks;
    } catch (error) { if (error instanceof KnowledgeError) throw error; throw new KnowledgeError("PERSISTENCE_UNAVAILABLE", "Knowledge chunks could not be retrieved."); }
  }

  async search(context: ResolvedIdentityContext, query: KnowledgeSearchQuery): Promise<KnowledgeSearchResponse> {
    const identity = trustedIdentity(context); const validated = validateSearchQuery(query);
    try {
      const records = await this.#repository.search(identity, validated);
      if (records.some((record) => record.tenantId !== identity.tenant.tenantId || !Number.isFinite(record.score) || Array.from(record.content).length > MAX_CHUNK_CODEPOINTS)) {
        throw new KnowledgeError("INVALID_CONTEXT", "Knowledge repository returned an invalid tenant-scoped search result.");
      }
      const results = records.slice(0, validated.limit).map(({ tenantId: _tenantId, ...result }) => Object.freeze(result));
      return Object.freeze({ query: validated.query, results: Object.freeze(results) });
    }
    catch (error) {
      if (error instanceof KnowledgeError) throw error;
      throw new KnowledgeError("PERSISTENCE_UNAVAILABLE", "Knowledge search failed.");
    }
  }

  async deactivate(context: ResolvedIdentityContext, documentId: string): Promise<boolean> {
    const identity = trustedIdentity(context); validateId(documentId); const now = this.#clock();
    try { return await this.#repository.deactivate(identity, documentId, now.toISOString()); }
    catch { throw new KnowledgeError("PERSISTENCE_UNAVAILABLE", "Knowledge document could not be deactivated."); }
  }
}

function validateId(value: string): void {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new KnowledgeError("INVALID_INPUT", "Knowledge document ID is invalid.");
}
export function validateSearchQuery(value: unknown): KnowledgeSearchQuery {
  if (!plainRecord(value) || Object.keys(value).some((key) => key !== "query" && key !== "limit") ||
      typeof value.query !== "string") throw new KnowledgeError("QUERY_INVALID", "Knowledge search query is invalid.");
  const query = value.query.trim().normalize("NFC");
  if (!query || query.length > 256 || /[\u0000-\u001f\u007f]/.test(query)) throw new KnowledgeError("QUERY_INVALID", "Knowledge search query must contain 1 to 256 printable characters.");
  const limit = value.limit === undefined ? 5 : value.limit;
  if (!Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > 8) throw new KnowledgeError("RESULT_LIMIT_INVALID", "Knowledge search limit must be between 1 and 8.");
  return Object.freeze({ query, limit: limit as number });
}
