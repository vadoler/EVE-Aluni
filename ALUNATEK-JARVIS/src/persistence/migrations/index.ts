import type { Migration } from "./runner.ts";

const securityAuditAndApprovalMigration: Migration = Object.freeze({
  version: "2026-12-01-001",
  description: "JARVIS security audit and approval records",
  async up(executor) {
    await executor.query("CREATE TABLE jarvis.audit_events (event_id UUID PRIMARY KEY, occurred_at TIMESTAMPTZ NOT NULL, correlation_id TEXT NOT NULL, principal_id TEXT NULL, tenant_id TEXT NULL, agent_id TEXT NULL, session_id TEXT NULL, tool_id TEXT NULL, tool_version TEXT NULL, action TEXT NOT NULL, event_type TEXT NOT NULL CHECK (event_type IN ('authorization','approval_requested','approval_approved','approval_rejected','approval_expired','execution','execution_failed')), outcome TEXT NOT NULL CHECK (outcome IN ('allowed','denied','pending','approved','rejected','expired','started','failed','completed')), reason_code TEXT NOT NULL, risk_level TEXT NULL CHECK (risk_level IS NULL OR risk_level IN ('low','moderate','high','critical')), approval_id UUID NULL, metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata)='object' AND pg_column_size(metadata)<=4096))");
    await executor.query("CREATE INDEX audit_events_tenant_time_idx ON jarvis.audit_events (tenant_id, occurred_at DESC)");
    await executor.query("CREATE INDEX audit_events_correlation_idx ON jarvis.audit_events (correlation_id, occurred_at)");
    await executor.query("CREATE INDEX audit_events_approval_idx ON jarvis.audit_events (approval_id) WHERE approval_id IS NOT NULL");
    await executor.query("CREATE TABLE jarvis.approval_requests (approval_id UUID PRIMARY KEY, principal_id TEXT NOT NULL, tenant_id TEXT NOT NULL, agent_id TEXT NOT NULL, tool_id TEXT NOT NULL, tool_version TEXT NOT NULL, action TEXT NOT NULL, arguments_hash CHAR(64) NOT NULL CHECK (arguments_hash ~ '^[0-9a-f]{64}$'), risk_level TEXT NOT NULL CHECK (risk_level IN ('high','critical')), created_at TIMESTAMPTZ NOT NULL, expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at), state TEXT NOT NULL CHECK (state IN ('pending','approved','rejected','expired','consumed')), approver_id TEXT NULL, decided_at TIMESTAMPTZ NULL, nonce_hash CHAR(64) NULL CHECK (nonce_hash IS NULL OR nonce_hash ~ '^[0-9a-f]{64}$'), decision_audited BOOLEAN NOT NULL DEFAULT FALSE, CHECK ((state = 'pending' AND approver_id IS NULL AND decided_at IS NULL AND nonce_hash IS NOT NULL) OR (state IN ('approved','rejected') AND approver_id IS NOT NULL AND decided_at IS NOT NULL AND nonce_hash IS NULL) OR (state IN ('expired','consumed') AND nonce_hash IS NULL)))");
    await executor.query("CREATE INDEX approval_requests_tenant_state_expiry_idx ON jarvis.approval_requests (tenant_id, state, expires_at)");
    await executor.query("CREATE INDEX approval_requests_requester_idx ON jarvis.approval_requests (tenant_id, principal_id, created_at DESC)");
  },
});

const knowledgeHubMigration: Migration = Object.freeze({
  version: "2026-12-01-002",
  description: "Tenant-scoped JARVIS Knowledge Hub documents and chunks",
  async up(executor) {
    await executor.query("CREATE TABLE jarvis.knowledge_documents (id UUID PRIMARY KEY, tenant_id TEXT NOT NULL, title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200), source_type TEXT NOT NULL CHECK (source_type IN ('user_provided','url_reference','file_reference','internal_reference')), source_id TEXT NOT NULL CHECK (length(source_id) BETWEEN 1 AND 256), source_reference TEXT NULL CHECK (source_reference IS NULL OR length(source_reference)<=512), content_reference TEXT NULL CHECK (content_reference IS NULL OR length(content_reference)<=512), content_hash CHAR(64) NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'), status TEXT NOT NULL CHECK (status IN ('active','archived')), created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL, metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata)='object' AND pg_column_size(metadata)<=2048), UNIQUE (tenant_id,id), UNIQUE (tenant_id,content_hash))");
    await executor.query("CREATE INDEX knowledge_documents_tenant_status_updated_idx ON jarvis.knowledge_documents (tenant_id, status, updated_at DESC)");
    await executor.query("CREATE TABLE jarvis.knowledge_chunks (id UUID PRIMARY KEY, document_id UUID NOT NULL, tenant_id TEXT NOT NULL, content TEXT NOT NULL CHECK (length(content)>0 AND char_length(content)<=1000), chunk_index INTEGER NOT NULL CHECK (chunk_index>=0), source_reference TEXT NULL CHECK (source_reference IS NULL OR length(source_reference)<=512), metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata)='object' AND pg_column_size(metadata)<=2048), UNIQUE (tenant_id,document_id,chunk_index), FOREIGN KEY (tenant_id,document_id) REFERENCES jarvis.knowledge_documents (tenant_id,id) ON DELETE CASCADE)");
    await executor.query("CREATE INDEX knowledge_chunks_tenant_document_order_idx ON jarvis.knowledge_chunks (tenant_id,document_id,chunk_index)");
    await executor.query("CREATE INDEX knowledge_chunks_search_idx ON jarvis.knowledge_chunks USING GIN (to_tsvector('simple', content))");
  },
});

const memoryFoundationMigration: Migration = Object.freeze({
  version: "2026-12-01-003",
  description: "Tenant-scoped JARVIS memory records",
  async up(executor) {
    await executor.query("CREATE TABLE jarvis.memory_records (id UUID PRIMARY KEY, tenant_id TEXT NOT NULL, category TEXT NOT NULL CHECK (category IN ('preference','project_context','workflow','fact')), content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 4000), content_hash CHAR(64) NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'), status TEXT NOT NULL CHECK (status IN ('active','archived','expired')), source_type TEXT NOT NULL CHECK (source_type IN ('user_explicit','host_context','workflow_summary','verified_fact')), source_reference TEXT NULL CHECK (source_reference IS NULL OR length(source_reference)<=256), created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL, expires_at TIMESTAMPTZ NULL, priority SMALLINT NOT NULL CHECK (priority BETWEEN 0 AND 5), metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata)='object' AND pg_column_size(metadata)<=1024), UNIQUE (tenant_id, category, content_hash))");
    await executor.query("CREATE INDEX memory_records_tenant_lifecycle_idx ON jarvis.memory_records (tenant_id, status, expires_at)");
    await executor.query("CREATE INDEX memory_records_search_idx ON jarvis.memory_records USING GIN (to_tsvector('simple', content))");
  },
});

/** Explicit JARVIS-owned migrations only. Eve runtime/workflow tables are excluded. */
export const jarvisMigrations: readonly Migration[] = Object.freeze([securityAuditAndApprovalMigration, knowledgeHubMigration, memoryFoundationMigration]);
