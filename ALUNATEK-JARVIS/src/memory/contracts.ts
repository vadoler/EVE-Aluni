import type { ResolvedIdentityContext } from "../identity/contracts.ts";

export type MemoryCategory = "preference" | "project_context" | "workflow" | "fact";
export type MemoryStatus = "active" | "archived" | "expired";
export type MemorySourceType = "user_explicit" | "host_context" | "workflow_summary" | "verified_fact";
export type MemoryMetadata = Readonly<{ label?: string; tags?: readonly string[] }>;
export type MemoryLifecyclePolicy = Readonly<{
  ttlDaysByCategory: Readonly<Record<MemoryCategory, number | null>>;
  maxTtlDays: number;
  maxContentCodepoints: number;
  maxResults: number;
  allowNeverExpire: boolean;
}>;
export type MemoryRecord = Readonly<{
  id: string; tenantId: string; category: MemoryCategory; content: string; contentHash: string;
  status: MemoryStatus; source: Readonly<{ type: MemorySourceType; reference: string | null }>;
  createdAt: string; updatedAt: string; expiresAt: string | null; priority: number; metadata: MemoryMetadata;
}>;
export type MemoryCreateInput = Readonly<{
  category: MemoryCategory; content: string; source: Readonly<{ type: MemorySourceType; reference?: string | null }>;
  expiresAt?: string | null; priority?: number; metadata?: MemoryMetadata;
}>;
export type MemoryUpdateInput = Readonly<{ content?: string; expiresAt?: string | null; priority?: number; metadata?: MemoryMetadata }>;
export type MemorySearchQuery = Readonly<{ query: string; categories?: readonly MemoryCategory[]; limit?: number }>;
export type MemorySearchResult = Readonly<Pick<MemoryRecord, "id" | "category" | "content" | "source" | "createdAt" | "updatedAt" | "expiresAt" | "priority" | "metadata"> & { score: number }>;
export type MemorySearchResponse = Readonly<{ query: string; results: readonly MemorySearchResult[] }>;
export type MemorySearchRow = MemorySearchResult & Readonly<{ tenantId: string; status: MemoryStatus }>;

export interface MemoryRepository {
  create(context: ResolvedIdentityContext, record: MemoryRecord): Promise<void>;
  get(context: ResolvedIdentityContext, id: string): Promise<MemoryRecord | null>;
  update(context: ResolvedIdentityContext, record: MemoryRecord): Promise<boolean>;
  archive(context: ResolvedIdentityContext, id: string, updatedAt: string): Promise<boolean>;
  expireDue(context: ResolvedIdentityContext, now: string): Promise<number>;
  search(context: ResolvedIdentityContext, input: MemorySearchQuery, now: string): Promise<readonly MemorySearchRow[]>;
}

export type MemoryErrorCode = "INVALID_CONTEXT" | "INVALID_INPUT" | "INVALID_METADATA" | "SECRET_LIKE_CONTENT" | "CONTENT_TOO_LARGE" | "DUPLICATE_MEMORY" | "MEMORY_NOT_FOUND" | "QUERY_INVALID" | "RESULT_LIMIT_INVALID" | "PERSISTENCE_UNAVAILABLE" | "AUDIT_UNAVAILABLE";
export class MemoryError extends Error {
  readonly code: MemoryErrorCode;
  constructor(code: MemoryErrorCode, message: string) { super(message); this.name = "MemoryError"; this.code = code; }
}
