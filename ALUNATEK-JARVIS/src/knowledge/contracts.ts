import type { ResolvedIdentityContext } from "../identity/contracts.ts";

export type KnowledgeSourceType = "user_provided" | "url_reference" | "file_reference" | "internal_reference";
export type KnowledgeDocumentStatus = "active" | "archived";
export type KnowledgeMetadata = Readonly<{
  category?: string;
  language?: string;
  tags?: readonly string[];
}>;
export type KnowledgeSource = Readonly<{
  type: KnowledgeSourceType;
  sourceId: string;
  reference: string | null;
}>;
export type KnowledgeDocument = Readonly<{
  id: string;
  tenantId: string;
  title: string;
  source: KnowledgeSource;
  contentReference: string | null;
  contentHash: string;
  status: KnowledgeDocumentStatus;
  createdAt: string;
  updatedAt: string;
  metadata: KnowledgeMetadata;
}>;
export type KnowledgeChunk = Readonly<{
  id: string;
  documentId: string;
  tenantId: string;
  content: string;
  index: number;
  sourceReference: string | null;
  metadata: Readonly<{ sourceType: KnowledgeSourceType }>;
}>;
export type KnowledgeSearchQuery = Readonly<{ query: string; limit?: number }>;
export type KnowledgeCitation = Readonly<{
  citationId: string;
  documentId: string;
  documentTitle: string;
  chunkId: string;
  chunkIndex: number;
  sourceType: KnowledgeSourceType;
  sourceId: string;
  sourceReference: string | null;
}>;
export type KnowledgeSearchResult = Readonly<{
  citation: KnowledgeCitation;
  content: string;
  score: number;
}>;
/** Repository row includes tenant for a second isolation check before serialization. */
export type KnowledgeSearchRecord = KnowledgeSearchResult & Readonly<{ tenantId: string }>;
export type KnowledgeSearchResponse = Readonly<{ query: string; results: readonly KnowledgeSearchResult[] }>;
export type KnowledgeIngestInput = Readonly<{
  title: string;
  source: KnowledgeSource;
  content: string;
  contentReference?: string | null;
  metadata?: KnowledgeMetadata;
}>;

export interface KnowledgeRepository {
  create(context: ResolvedIdentityContext, document: KnowledgeDocument, chunks: readonly KnowledgeChunk[]): Promise<void>;
  getDocument(context: ResolvedIdentityContext, documentId: string): Promise<KnowledgeDocument | null>;
  getChunks(context: ResolvedIdentityContext, documentId: string): Promise<readonly KnowledgeChunk[]>;
  search(context: ResolvedIdentityContext, input: KnowledgeSearchQuery): Promise<readonly KnowledgeSearchRecord[]>;
  deactivate(context: ResolvedIdentityContext, documentId: string, updatedAt: string): Promise<boolean>;
}

export type KnowledgeErrorCode =
  | "INVALID_CONTEXT" | "INVALID_INPUT" | "INVALID_METADATA" | "SECRET_LIKE_CONTENT"
  | "EMPTY_DOCUMENT" | "DOCUMENT_TOO_LARGE" | "DUPLICATE_DOCUMENT"
  | "DOCUMENT_NOT_FOUND" | "QUERY_INVALID" | "RESULT_LIMIT_INVALID" | "PERSISTENCE_UNAVAILABLE";
export class KnowledgeError extends Error {
  readonly code: KnowledgeErrorCode;
  constructor(code: KnowledgeErrorCode, message: string) { super(message); this.name = "KnowledgeError"; this.code = code; }
}
