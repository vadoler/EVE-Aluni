# ALUNATEK JARVIS

**Enterprise Intelligence Infrastructure**

> Centralized enterprise intelligence. Shared knowledge. Controlled agents. Durable execution.

JARVIS is the central intelligence infrastructure under development for the Alunatek ecosystem. Built upon **Vercel's `eve` framework** (a filesystem-first, TypeScript-native runtime for durable, long-running AI agents), JARVIS is designed to unify enterprise knowledge, persistent memory, integrations, analytical capabilities, and specialized AI agents within a modular, auditable, and controlled environment.

Rather than functioning as an isolated chatbot, JARVIS is conceived as a shared intelligence platform: a central system where knowledge, operational context, and agent capabilities are defined once as versioned code and markdown, and dynamically reused by authorized internal agents, products, and external assistants.

---

## 01 — Vision

Build an independent enterprise intelligence core capable of centralizing organizational knowledge, coordinating specialized subagents, assisting with high-stakes operational decisions, and connecting Alunatek's digital ecosystem through controlled services, channels, and APIs.

By adopting **Vercel `eve`** as its underlying agent runtime, JARVIS evolves from a local AI prototype into a cloud-native, durable production platform capable of surviving pauses, human-in-the-loop approvals, and redeploys while supporting internal operations, business intelligence, product assistance, and marketing workflows.

### Core objectives

- **Unified knowledge:** Maintain a shared, versioned, and reliable source of enterprise information.
- **Filesystem-first modular intelligence:** Define agents, skills, tools, and subagents as clean directory structures (`agent/`) without duplicating the knowledge layer.
- **Durable operational memory:** Preserve validated decisions, multi-turn session states, and contextual experiences across channels.
- **Controlled integrations & sandboxing:** Connect external platforms through permission-aware tools, isolated compute sandboxes, and explicit human approval gates.
- **Dynamic multi-tenant resolution:** Resolve instructions, models, tools, and access scopes dynamically per user, role, or product context at runtime.
- **Multi-channel intelligence:** Deliver unified capabilities across internal dashboards, Slack, GitHub, HTTP APIs, web applications, and product assistants.

---

## 02 — Ecosystem

JARVIS serves as the intelligence foundation for the entire Alunatek ecosystem, powered by `eve`'s durable session management and Vercel's AI Gateway.

| Domain | Purpose | `eve` Framework Alignment |
|---|---|---|
| **JARVIS Core** | Intelligence orchestration and operational coordination | Root `agent/` orchestrator & `defineDynamic` runtime |
| **Knowledge Hub** | Central enterprise information and documentation | Versioned Markdown playbooks (`skills/`) & Semantic Index |
| **Agent Runtime** | Durable execution environment for specialized agents | Vercel Workflows, isolated `sandbox/`, and `subagents/` |
| **Memory System** | Persistent contextual and operational memory | Reconnectable session streams & persistent memory slots |
| **Products** | Shared product information and technical specs | Scoped `skills/` and read-only Product API `tools/` |
| **Marketing** | Campaign planning, content, and performance insights | Scheduled jobs (`schedules/`) & multi-channel workflows |
| **Analytics** | Metrics, evaluation, and business intelligence | Typed analytical `tools/` & automated `evals/` |
| **Integrations** | External platforms, services, and APIs | MCP `connections/`, Vercel Connect & native `channels/` |
| **Web Assistants** | Public-facing and product-specific AI experiences | Reconnectable HTTP session streams & AI SDK UI |

### Shared intelligence

The ecosystem is built around a shared knowledge and capability foundation. Through `eve`'s dynamic resolution (`defineDynamic`), agents resolve their available skills, tools, and knowledge boundaries at the start of every turn according to the user's identity, role, and permissions.

This allows enterprise intelligence to be updated centrally in the repository without maintaining separate knowledge bases or duplicated logic for every assistant.

---

## 03 — Architecture

JARVIS follows a **filesystem-first modular architecture** powered by Vercel `eve`, separating interface channels, runtime orchestration, shared intelligence services, and persistence layers.

```text
ALUNATEK ECOSYSTEM (MULTI-CHANNEL)
│
├── Web Applications & Product Assistants (HTTP Stream)
├── Internal Dashboard
├── Team Channels (Slack, Teams, WhatsApp)
└── Engineering Channels (GitHub, Linear)
        │
        ▼
IDENTITY, GATEWAY & CHANNELS (eve/channels)
Authentication (OIDC / Vercel Connect) · Dynamic Context · Rate Limiting
        │
        ▼
JARVIS AGENT RUNTIME (Vercel eve Engine)
├── agent.ts / instructions.ts  (Dynamic Role & Model Routing via AI Gateway)
├── subagents/                  (Specialist Child Agents & Delegation)
├── skills/                     (On-Demand Markdown Playbooks)
├── schedules/                  (Recurring Autonomous Workflows)
└── sandbox/                    (Isolated Per-Agent Compute Environment)
        │
        ▼
SHARED INTELLIGENCE SERVICES
│
├── Knowledge API               (Versioned Retrieval & Citations)
├── Memory API                  (Session State & Long-Term Graph/Store)
├── Tool Gateway (tools/ & MCP) (Typed Connectors & External MCP Servers)
└── Approval System             (Human-in-the-Loop Pause & Resume Gates)
        │
        ▼
PERSISTENCE & DATA
│
├── Enterprise Database
├── Semantic Index
├── Document Storage (Vercel Blob)
└── Durable Workflow Queue
        │
        ▼
INTEGRATION LAYER (connections/)
│
├── Metricool
├── Google Drive
├── Alunatek Product APIs
├── GitHub Repositories
└── External Enterprise Services
```

### Filesystem-first structural contract

Within the codebase, JARVIS enforces strict separation of concerns through `eve`'s directory conventions:

- **`agent/instructions.ts`**: Dynamically injects system prompts, SLAs, and compliance boundaries based on authenticated session attributes.
- **`agent/skills/`**: Stores modular domain procedures loaded on demand only when a task requires them, keeping context windows lean and accurate.
- **`agent/tools/`**: Exposes strongly-typed TypeScript functions (validated via Zod) for querying databases, internal APIs, and analytics.
- **`agent/subagents/`**: Encapsulates specialized child agents that execute isolated tasks and report synthesized results back to JARVIS.
- **`agent/connections/`**: Manages external Model Context Protocol (MCP) servers and OAuth-authenticated connectors.

---

## 04 — Knowledge Hub

The Knowledge Hub is the central source of truth for enterprise information, combining structured data repositories with `eve`'s on-demand skill loading.

It is designed to manage and organize:

- Company information, governance, and internal policies.
- Alunatek products, services, and technical specifications.
- Operational manuals, SOPs, and engineering documentation.
- Approved public content and brand guidelines.
- Customer-facing support knowledge.
- Structured operational metrics and historical records.
- Validated organizational decisions and post-mortems.

### Knowledge lifecycle

```text
SOURCE INGESTION (Drive, Repos, APIs)
      ↓
EXTRACTION & PROCESSING
      ↓
CLASSIFICATION & INDEXING (Semantic + Skill Mapping)
      ↓
VALIDATION & PERMISSIONS (Role-Based Access Boundaries)
      ↓
VERSIONED PUBLICATION (Git & Knowledge Store)
      ↓
DYNAMIC RESOLUTION (defineDynamic per Session)
      ↓
CITED AI RESPONSE
```

Knowledge is versioned, validated, and assigned strict access boundaries. Agents retrieve information exclusively from approved sources and explicitly acknowledge when evidence is unavailable. Updates to knowledge or procedural `skills/` take effect immediately upon publication without requiring model retraining.

---

## 05 — Memory & Learning

JARVIS distinguishes between static enterprise knowledge, active session state, operational events, and validated organizational learning.

| Memory layer | Description | Runtime Mechanism |
|---|---|---|
| **Semantic** | Verified facts, documentation, products, and policies | Knowledge Hub, Semantic Index & `skills/` |
| **Episodic** | Multi-turn conversations, user preferences, and past decisions | `eve` durable session history & persistent user memory slots |
| **Operational** | Current metrics, active campaign data, and system states | Live `tools/` queries & `sandbox/` workspace state |
| **Learning** | Analytical findings, hypotheses, and validated experiences | Evaluated outcomes promoted after human approval |

### Evidence-based learning & human approvals

Learning is strictly evidence-based. AI-generated hypotheses or analytical findings are never automatically promoted to verified enterprise facts.

Using `eve`'s built-in **Approval System**, any action that mutates external state, publishes content, or updates core enterprise knowledge automatically pauses execution and triggers an approval request to authorized personnel via Slack, GitHub, or the internal dashboard before resuming.

---

## 06 — Agent System

JARVIS acts as the central orchestrator, delegating domain-specific tasks to specialized `subagents/` operating within isolated sandboxes and controlled permission scopes.

| Agent / Subagent | Responsibility | Primary Tools & Scopes |
|---|---|---|
| **JARVIS (Core)** | Coordination, intent routing, orchestration, and final synthesis | Full subagent delegation, session context, global memory |
| **Products** | Verified product information, specs, and technical documentation | Product APIs, technical `skills/`, read-only docs |
Usa el código con precaución.
| Marketing | Campaign planning, content generation, and workflow execution | Metricool tools, brand guidelines, scheduled jobs |
| Analytics | Performance tracking, KPI metrics, and data interpretation | Read-only SQL/BI connectors, analytical sandbox/ |
| Commercial | Sales assistance, proposal drafting, and business intelligence | CRM connections, pricing rules, commercial playbooks |
| Support | Customer inquiries, troubleshooting, and ticket escalation | Customer knowledge base, ticketing tools, escalation rules |
| Development | Technical documentation, code triage, and engineering assistance | GitHub tools, repository context, CI/CD diagnostics |
| Operations | Internal workflows, SOP execution, and operational support | Google Drive, internal APIs, task queues |

Agent configuration & lifecycle

Each subagent is governed by explicit declarative configuration:
• Identity & dynamic instructions: Purpose, persona, and role-specific system rules (instructions.ts).
• Model routing: Task-appropriate LLM selection managed via Vercel AI Gateway (e.g., fast models for triage, high-reasoning models for synthesis).
• Scoped capabilities: Explicit allowlists of skills/, tools/, and MCP connections/.
• Execution guardrails: Isolated sandbox/ compute limits, rate limits, and mandatory human approval triggers.
• Evaluation & versioning: Managed through Git version control and automated eve evaluations (evals/) to prevent regressions before promotion to production.

07 — Marketing & Analytics

JARVIS supports data-driven marketing and operational analysis by combining eve's durable workflows, scheduled triggers (schedules/), and human approval gates.
text CAMPAIGN REQUEST / SCHEDULED TRIGGER ↓ JARVIS CORE ORCHESTRATION ↓ PRODUCT & ANALYTICS SUBAGENT DELEGATION ↓ METRIC RETRIEVAL (Metricool & Internal BI Tools) ↓ STRATEGY & CONTENT PROPOSAL (Generated in Sandbox) ↓ HUMAN REVIEW (eve Approval Gate via Slack / Dashboard) ↓ AUTHORIZED EXECUTION ↓ RESULT EVALUATION (Automated Post-Campaign Eval) ↓ VALIDATED LEARNING (Promoted to Knowledge Hub) 

Planned capabilities

• Campaign strategy and multi-channel content planning.
• Audience segmentation and Ideal Customer Profile (ICP) analysis.
• Copywriting, CTA development, and brand-aligned asset briefs.
• Automated campaign calendars driven by eve schedules/.
• KPI definition, cohort comparison, and performance evaluation.
• Evidence-based optimization recommendations backed by historical data.
Metricool is integrated as a typed connector in tools/ for read-oriented social and campaign analytics, subject to API permission scopes and human review before any external publishing action.

08 — Integrations

Integrations extend JARVIS beyond its internal intelligence layer using eve's modular tools/, native channels/, and Model Context Protocol (connections/).

Integration	Planned Use	Integration Pattern
Metricool	Campaign metrics and social performance analytics	Custom typed tool/ with isolated API credentials
Google Drive	Authorized document ingestion and SOP synchronization	OAuth connector + scheduled ingestion pipeline
Product APIs	Real-time verified data from Alunatek products	Typed REST/GraphQL tools/ with schema validation
GitHub	Technical documentation, issue triage, and PR workflows	Native eve/channels/github + @vercel/connect
Communication Channels	Team interaction and approval workflows	Native eve/channels (Slack, Microsoft Teams, Discord)
External MCP Servers	Standardized third-party enterprise tools	Declarative agent/connections/ via MCP

All integrations enforce credential isolation (via Vercel OIDC tokens and Vercel Connect), strict read/write permission scopes, deterministic error handling, and full execution traceability.

09 — Web Intelligence

JARVIS serves as the unified intelligence backend for Alunatek's web applications, customer portals, and embedded product assistants.
Through eve's stable HTTP message routes and reconnectable session streams, frontend applications built with Next.js and Vercel AI SDK UI connect directly to JARVIS without exposing internal orchestration logic or credentials.

Web integration capabilities

• Reconnectable streaming sessions: Users can start a conversation in a web app, reload the page, or switch devices without losing turn state or active tool execution progress.
• Context-aware product assistants: Web widgets pass authenticated user metadata and current application state to defineDynamic, allowing JARVIS to tailor responses to the user's active product tier and permissions.
• Cross-channel continuity: A session initiated via a web assistant can seamlessly escalate to internal support teams on Slack or GitHub while preserving full conversational and operational context.
• Generative UI support: Structured JSON outputs from JARVIS tools render rich, interactive UI components (charts, product cards, approval prompts) directly inside Alunatek web interfaces.

10 — Observability, Governance & Deployment

Running enterprise AI in production requires full visibility into agent reasoning, token consumption, latency, and security boundaries.

Production observability (Vercel Agent Runs)

Every JARVIS execution turn is automatically instrumented through Vercel Agent Runs and CLI/MCP inspection tools (vercel agent-runs), providing:
• End-to-end step traces: Complete visibility into model calls, skills/ loaded, subagents/ invoked, and tools/ executed per turn.
• Cost & token accounting: Granular breakdown of input, cached, and output tokens across different triggers (HTTP, Slack, GitHub, Schedules).
• Deterministic evaluations (evals/): Automated test suites that benchmark agent accuracy, citation fidelity, and tool-calling safety before deploying updates.

Deployment & governance model

• Git-driven lifecycle: Because JARVIS is defined as code and Markdown on disk, every change to instructions, skills, or tools undergoes standard pull request reviews, CI checks, and instant rollback capabilities.
• Zero-secret authentication: Production deployments on Vercel utilize short-lived OpenID Connect (VERCEL_OIDC_TOKEN) authentication for AI Gateway and connected services, eliminating static API key exposure.

<FollowUp>
Si quieres ajustar aún más este documento para presentarlo a tu equipo o dirección, dime:
* **Si prefieres la versión traducida al español** (manteniendo los términos técnicos clave)
* **Qué integraciones o subagentes específicos de Alunatek** ya tienen nombre propio para incluirlos en las tablas

Puedo generar la versión final lista para subir a tu repositorio.
</FollowUp>

# JARVIS Eve Spike Build Support

Isolated Eve/TypeScript prototype. No business integrations, credentials, database, Docker, or Python are configured.

- `npm.cmd run build`: compile the Eve app.
- `npm.cmd run dev`: start Eve's local development runtime.
- Model: deterministic built-in `mockModel`; it returns a fixed response and makes no provider requests.
- Tool surface: optional default tools disabled; root agent tool disabled; only `prototype_status` is authored.
