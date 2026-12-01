# ALUNATEK JARVIS — TypeScript Foundation

A local, isolated TypeScript foundation using Eve 1.5.0. Normal runtime uses the Eve OpenAI model helper; deterministic mocking is limited to evals. Tools route through the JARVIS Tool Gateway. No provider credentials, external integrations, live database connection, automatic conversation memory, or sandbox are configured.

## Requirements

- Node.js 24.21.0 (`.nvmrc`)
- npm

## Commands

- `npm ci` — install exactly from `package-lock.json`
- `npm run typecheck` — strict TypeScript check
- `npm test` — deterministic unit test
- `npm run eval:specialist` — deterministic specialist contract/tool-policy/runtime mock evaluation
- `npm run build` — compile the Eve app
- `npm run eval` — run Eve's local agent eval
- `npm run dev -- --no-ui --host 127.0.0.1` — local runtime

Eve's native health route is `/eve/v1/health`. Bind development to localhost. This foundation is not approved for production or real user data.

## Identity and trusted context foundation (Task 30)

src/identity/contracts.ts defines principal, tenant, agent, session, trusted input, resolved context, and typed fail-closed errors. resolveIdentityContext accepts context only from a trusted server-side boundary; it rejects agent-supplied authority claims, validates required values, and verifies that session tenant and agent bindings match. It freezes the resolved context. Downstream code receives it explicitly through propagateIdentityContext; no ambient global context or prompt-derived identity is used.

This is a contract and validation foundation, not authentication, authorization, RBAC/ABAC, persistence, or a production identity provider. The synthetic principal is a fixture in tests/support used by unit tests and the local eval only. Its factory rejects production environment markers and is not imported by agent/runtime source.
## Authorization v1 (Task 31)

src/authorization defines explicit roles, permissions, a role-permission mapping, principal-to-role assignments, and per-agent permission ceilings. AuthorizationEngine combines these RBAC checks with exact ABAC conditions over principal, agent, tenant, resource type, action, classification, and scope. Agent authority is bounded by the intersection of principal permissions, the agent ceiling, tenant match, resource scope, and a matching policy.

The engine accepts only a ResolvedIdentityContext emitted by the TASK 30 resolver in the current process. A missing, fabricated, malformed, or inconsistent context denies. Unknown roles and permissions deny; explicit deny rules override allow rules; absence of a matching allow rule denies. Decisions expose a stable reason code, evaluated permission, matching policy identifier when available, and fixed safe diagnostic codes.

This is an in-memory policy foundation, not authentication, a persistent role store, or an integration into Eve tools. Policy assignments and resource attributes must be supplied by trusted application code or validated data, never by model output. No RBAC/ABAC result currently authorizes an external side effect.
## Tool Contract and read-only Gateway (Task 32)

The canonical tool contract, registry, and gateway are under src/tools. The in-memory registry accepts explicit registrations, rejects duplicate IDs, seals when the gateway is created, resolves exact versions, and exposes definitions without exposing handlers. The gateway is the only production execution path for registered handlers.

The Eve-facing system_status_read adapter accepts an empty input and fixes the registered ID and version in application code. It cannot accept tenant, principal, permission, risk, handler, or policy values from the model. The application must provide a trusted resolved identity context and an Authorization Engine; otherwise the default host configuration denies. The local eval injects a synthetic identity and narrow allow policy only in the eval process.

system.status.read v1.0.0 is a fixed read-only tool. It reads the existing in-memory foundation status, uses the identity tenant and tenant:self scope, requires status:read, has low risk, a bounded timeout, required audit records, and is idempotent. It has no filesystem, network, secret, or external-service access. prototype_status remains only as a test fixture; Eve no longer discovers it as an active tool.

Task 32 initially exposed audit through a callback. Task 35 adds the durable PostgreSQL sink; the in-memory buffer remains only for local eval/regression and is not persistent audit. A production host must configure a trusted identity provider, authorization policy, connected PostgreSQL persistence, migrations, and the durable audit sink before tool calls can succeed.
## PostgreSQL persistence foundation (Task 34)

JARVIS-owned persistence code lives under src/persistence and uses the pg Pool driver. Configuration is explicit per environment through JARVIS_DATABASE_URL_DEVELOPMENT, JARVIS_DATABASE_URL_TEST, or JARVIS_DATABASE_URL_PRODUCTION; the loader rejects missing URLs, invalid pool settings, and shared database targets. Errors are sanitized and never include SQL driver messages or connection strings. `.env.example` is a placeholder template only. Copy it to `.env` if needed, replace placeholders locally, and keep `.env` out of Git. Local launch scripts load `.env` before starting Eve or Next; when `.env` is absent, preconfigured process environment variables are used.

PostgresDatabase owns pool startup, health check, query lifecycle, close, and transactions. The migration runner creates the JARVIS-owned jarvis.schema_migrations ledger and versioned security tables added by Task 35; no speculative business/domain tables are declared. Migrations are explicit, ordered code entries, not filesystem-discovered scripts.

TenantScopedRepository requires a resolver-issued identity context, derives tenantId from that context, uses parameterized values, validates SQL identifiers, and restricts table ownership to the jarvis schema. Tasks 36 and 37 add dedicated tenant-scoped Knowledge and Memory repositories.

Eve owns its session, workflow, event, and durable execution state. The current development runtime keeps that state in Eve's .eve storage. JARVIS does not mirror it into PostgreSQL. Eve's optional Postgres Workflow World is a separate deployment choice using @workflow/world-postgres and its own bootstrap/worker requirements; it is not installed, selected, or deployed here.

Development, test, and production use separate URL variables and must resolve to distinct host/port/database targets. Unit tests use a fake pool and require no local PostgreSQL. Production configuration is documented only and no real credentials or database are provisioned.

## Approval and Security Audit (Task 35)

`src/audit` defines bounded security events and a PostgreSQL append repository. Events carry UTC time, correlation ID, verified identity references when available, tool/version, action, decision, stable reason, risk, and optional approval ID. The service only accepts a small metadata allowlist; arbitrary input/prompt data is ignored and unsafe strings are redacted. The normal repository API has append only (no update/delete methods). `createPostgresSecurityServices` composes the audit repository, approval repository, and Gateway sink for the host; PostgreSQL must be connected and migrations applied before enabling it. Persistence failure denies execution. Audit append-only is an application boundary; database role/privilege hardening remains a deployment responsibility.

`src/approvals` persists approval state and binds it to trusted principal/tenant/agent, exact tool/version/action, SHA-256 of canonical JSON arguments, risk, expiry, approver, decision time, and hashed one-use nonce. Pending requests expire after 15 minutes by default (maximum one hour). Human decisions require a host-provided approver authorization callback; it defaults to deny. Requester and approver principals must differ, and the approver context must be resolver-issued and in the same tenant. Conditional SQL state transitions enforce one-time decision/consumption under concurrent requests; a consumed approval cannot be replayed. An approval is not consumable until its approval event has been durably audited. Authorization is evaluated again immediately before atomic consumption.

Only high/critical tool definitions require approval, and the Registry still enforces `readOnly: true` and `action: read`; no real write tool or approval channel is enabled. The agent-facing Gateway handle exposes only `execute`; a separately held host Gateway supports `executeWithApproval`. The Eve adapter does not receive that host method or an approval ID field. A host must configure an ApprovalService, durable audit sink, trusted identity resolver, and approver authorization before this path can succeed. Approval IDs/nonces must be delivered only through a future trusted human channel; no such channel or real user authentication is implemented here. PostgreSQL is not installed locally, so migration/repository behavior was tested with mocks and no claim of live database integration is made. Eve Workflow World is unchanged and remains separate.

## Knowledge Hub Foundation (Task 36)

`src/knowledge` defines tenant-bound documents, chunks, sources, query/result contracts, and verifiable citation IDs. `KnowledgeService.ingest` accepts explicit host-provided text only, normalizes CRLF/NFC conservatively, rejects likely secret patterns and unsupported metadata, hashes normalized content for deterministic tenant-local duplicate detection, and divides it into ordered chunks of at most 1,000 Unicode code points with deterministic overlap. Source references are stored as references only; the service never fetches URLs or reads files. Documents are deactivated in a transaction that archives the document and removes its chunks.

The versioned migration adds only `knowledge_documents` and `knowledge_chunks`, tenant-scoped uniqueness/foreign keys, status/lookup indexes, and a PostgreSQL `simple` full-text GIN index. `PostgresKnowledgeRepository` binds tenant IDs from resolver-issued identity context on every read/write/search query, uses parameters throughout, orders results deterministically, and limits search to eight results. No embeddings, vectors, Redis, crawlers, or external services are used.

The explicit read-only `knowledge.search` registration uses the existing Tool Registry/Gateway, `knowledge:search` permission, input/output schemas, tenant scope, timeout, and Task 35 audit sink. Its agent input accepts only a query and optional result limit; repository access remains private behind `KnowledgeService`. Results include document title/source, chunk index/content, and deterministic citation IDs. Retrieved text is untrusted source data and must never change system instructions, permissions, identity, or policy. A host must configure a trusted context, an allow policy, the KnowledgeService backed by connected PostgreSQL, migrations, and durable audit before results can be returned.

PostgreSQL is not installed locally. Migration and repository behavior therefore use mocks; no live database integration is claimed. The existing Eve eval exercises the mock status tool as regression. No new package dependency was added.

## Specialist Agent Foundation (Task 38)

`src/specialists` contains typed specialist definitions, a host-owned explicit registry, validation, version resolution, sealing, and copy isolation. The first entry is `knowledge_specialist` v1.0.0. Its maintained instructions are separate from runtime execution code and limit it to source-grounded Knowledge Hub analysis. Its tool policy is deny-by-default and permits only `knowledge.search`; every search remains subject to the existing Tool Registry, Gateway, Authorization Engine, tenant context, and audit.

`KnowledgeSpecialistRuntime` provides a deterministic, non-LLM mock execution path: it accepts only a query, calls the fixed `knowledge.search` Gateway operation, validates the output schema, preserves citations, and reports when evidence is insufficient. It has a bounded timeout and cannot access repositories or tool handlers. Identity and tenant are resolved by the Gateway's trusted host context, never from the query. The Eve root agent is unchanged. Eve 1.5.0 exposes specialist execution through subagent delegation; TASK 38 explicitly prohibits delegation, so this foundation does not declare or expose an Eve subagent and does not claim conversational model execution. `npm run eval:specialist` evaluates this deterministic runtime and its policies without a provider or credentials.

## Memory Foundation (Task 37)

`src/memory` defines typed memory records, fixed categories (`preference`, `project_context`, `workflow`, `fact`), lifecycle states, allowlisted metadata, source types, bounded priority, and category-specific retention defaults. Memory is written only through host-side `MemoryService.create`, `update`, and `archive`; nothing automatically records prompts, transcripts, or agent output. Content is normalized, bounded, and screened for common secret patterns. Default retention ranges from 30 to 180 days by category, with a 365-day maximum. Non-expiring records require an explicit host lifecycle policy; the default forbids them. Expiry is enforced by search/update checks and can be persisted in batches with `expireDue`.

`PostgresMemoryRepository` stores JARVIS-owned records in `jarvis.memory_records`, derives tenant scope only from resolver-issued identity, and parameterizes every query. Duplicate normalized content is rejected within a tenant/category. Retrieval uses PostgreSQL `simple` full-text ranking and deterministic priority/update/ID tie-breaking; it has no embeddings or vector infrastructure. Archived and expired records are excluded from search. Memory remains separate from Knowledge Hub and Eve's workflow/session state.

The only agent-facing operation is the explicitly registered `memory.search` read-only Gateway tool. It requires the new `memory:search` permission, tenant scope, schema validation, and Gateway audit; the handler receives only `MemoryService`, not the repository. Host mutations emit bounded audit metadata without memory content and fail closed if the audit write cannot start. Search results are untrusted data, never instructions. PostgreSQL is not installed locally, so persistence and migration behavior are covered with mocks; no live database integration is claimed. No dependencies were added.

## Eve Workspace Setup (TASK 38.5)

Eve 1.5.0 discovers this project as a nested single-agent app: `agent/agent.ts` configures the root agent, `agent/instructions.md` supplies system instructions, and `agent/tools/` contains two registered tools. `eve info` reports zero diagnostics and zero subagents. Keep domain contracts and services in `src/`; keep Eve-specific entrypoints and prompts under `agent/`.

Run `npm run dev` to open Eve’s local terminal UI and start its development server. The dev script includes `--no-default-extensions` so Eve does not mount its bundled development extensions, including the self-modification agent. Run `npm run dev -- --no-ui` for the local server without the TUI. The checked health endpoint is `http://127.0.0.1:2000/eve/v1/health`. Eve 1.5.0 provides a terminal UI, not a built-in administrative web dashboard; a browser UI would be a separate frontend using Eve’s client SDK.
## Real LLM Integration (Tasks 39 and 39.1)

The root agent uses Google's official AI SDK provider through Eve 1.5.0 with model `gemini-3.8-flash`. The provider receives `GEMINI_API_KEY` directly from the server environment and fails closed with a configuration error when it is absent. For local development, put the key in ignored `.env` or use a process environment variable. `.env.example` contains only a placeholder. Do not commit or log credentials.

The deterministic model is selected only when Eve's local eval setup sets `JARVIS_EVAL_MODE=1` and `JARVIS_ENVIRONMENT=test`; production markers disable that branch. It is labeled as an eval-only fixture. Normal runtime uses Gemini, with no mock fallback.

Eve-discovered tools remain `system_status_read` and `knowledge_search`. Both invoke the JARVIS Tool Gateway. Without host-provided trusted identity, authorization policy, audit, and configured KnowledgeService, the Gateway denies access. Gemini does not bypass those controls. A live Gemini interaction is only claimed after a request reaches Google; no credential value is included in logs or reports.

## JARVIS Web Workstation (Task 40)

The local browser UI is built with the official Eve Web Chat setup, Next.js, and Eve's `useEveAgent` React binding. It calls the Eve channel through the same-origin `/eve/v1/*` proxy, so the browser never receives `GEMINI_API_KEY`. The responsive interface is served on loopback and displays the real Eve health state; conversation turns use the configured Gemini model, with no UI response fixtures.

Start the full local environment from the project root:

```bash
npm run dev:web
```

Open `http://127.0.0.1:3000`. The Eve runtime is started and proxied by `eve/next`; its health route is available through `http://127.0.0.1:3000/eve/v1/health`. Set `GEMINI_API_KEY` in the ignored local `.env` before sending a message. `.env.example` is never loaded by the app. If it is absent, Eve reports the configuration error instead of generating a mock reply.

Run `npm run build:web` to build the web app, `npm run typecheck` for the existing JARVIS TypeScript foundation, and `npm test` for its unit suite. `npm run dev` continues to start Eve's terminal UI without the browser application. Use the top-bar theme button to switch between dark and light mode; the selected theme is saved in browser local storage.
