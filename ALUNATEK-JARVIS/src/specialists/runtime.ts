import type { ToolGatewayHandle } from "../tools/contracts.ts";
import type { KnowledgeCitation, KnowledgeSearchResponse } from "../knowledge/contracts.ts";
import { knowledgeSearchOutputSchema } from "../knowledge/schemas.ts";
import { SpecialistError } from "./contracts.ts";
import type { SpecialistDefinition } from "./contracts.ts";
import { SpecialistRegistry } from "./registry.ts";
import { knowledgeSpecialistDefinition } from "./knowledge-specialist.ts";

export type SpecialistExecutionResult = Readonly<{
  specialistId: "knowledge_specialist";
  version: string;
  status: "success" | "insufficient" | "denied" | "error";
  answer: string;
  citations: readonly KnowledgeCitation[];
  reasonCode?: string;
}>;
export type SpecialistRuntimeRequest = Readonly<{ query: string }>;

function validateRequest(value: unknown): SpecialistRuntimeRequest {
  if (typeof value !== "object" || value === null || Array.isArray(value) || Object.keys(value).some((key) => key !== "query") || typeof (value as Record<string, unknown>).query !== "string") throw new SpecialistError("INVALID_DEFINITION", "Specialist request is invalid.");
  const query = (value as { query: string }).query.trim().normalize("NFC");
  if (!query || Array.from(query).length > 256 || /[\u0000-\u001f\u007f]/.test(query)) throw new SpecialistError("INVALID_DEFINITION", "Specialist query must contain 1 to 256 safe characters.");
  return Object.freeze({ query });
}
function result(definition: SpecialistDefinition, status: SpecialistExecutionResult["status"], answer: string, citations: readonly KnowledgeCitation[] = [], reasonCode?: string): SpecialistExecutionResult {
  return Object.freeze({ specialistId: definition.id, version: definition.version, status, answer, citations: Object.freeze([...citations]), ...(reasonCode ? { reasonCode } : {}) });
}

/**
 * Deterministic, non-LLM specialist runtime used until a separately approved Eve invocation boundary exists.
 * Its only capability is a read through the existing Gateway; it has no repository or handler reference.
 */
export class KnowledgeSpecialistRuntime {
  readonly #registry: SpecialistRegistry;
  readonly #gateway: ToolGatewayHandle;
  constructor(registry: SpecialistRegistry, gateway: ToolGatewayHandle) { this.#registry = registry; this.#gateway = gateway; }

  async run(request: unknown, callerSignal?: AbortSignal): Promise<SpecialistExecutionResult> {
    let definition: SpecialistDefinition;
    try { definition = this.#registry.resolve("knowledge_specialist", "1.0.0"); }
    catch { return result(knowledgeSpecialistDefinition, "error", "Specialist configuration is unavailable.", [], "SPECIALIST_UNAVAILABLE"); }
    let input: SpecialistRuntimeRequest;
    try { input = validateRequest(request); }
    catch { return result(definition, "denied", "The request or trusted identity context is invalid.", [], "SPECIALIST_REQUEST_INVALID"); }

    try { this.#registry.assertToolAllowed(definition.id, "knowledge.search"); }
    catch { return result(definition, "denied", "The specialist tool policy denied the requested capability.", [], "TOOL_NOT_ALLOWED"); }
    if (callerSignal?.aborted) return result(definition, "denied", "The specialist request was cancelled.", [], "CANCELLED");

    const controller = new AbortController();
    let rejectCancellation: (reason?: unknown) => void = () => {};
    const cancellation = new Promise<never>((_resolve, reject) => { rejectCancellation = reject; });
    const abort = () => { controller.abort(); rejectCancellation(new Error("SPECIALIST_CANCELLED")); };
    callerSignal?.addEventListener("abort", abort, { once: true });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    try {
      const timeoutResult = new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => { timedOut = true; controller.abort(); reject(new Error("SPECIALIST_TIMEOUT")); }, definition.runtime.timeoutMs);
      });
      const execution = this.#gateway.execute({ toolId: "knowledge.search", version: "1.0.0", input: { query: input.query, limit: 5 } }, controller.signal);
      const toolResult = await Promise.race([execution, timeoutResult, cancellation]);
      if (toolResult.status === "denied") return result(definition, "denied", "Knowledge search was denied by the Tool Gateway.", [], toolResult.reasonCode ?? toolResult.code);
      if (toolResult.status === "error") return result(definition, "error", "Knowledge search failed safely.", [], toolResult.code);
      const parsed = knowledgeSearchOutputSchema.safeParse(toolResult.output);
      if (!parsed.success) return result(definition, "error", "Knowledge search returned an invalid result.", [], "SEARCH_OUTPUT_INVALID");
      const search = parsed.data as KnowledgeSearchResponse;
      if (search.results.length === 0) return result(definition, "insufficient", "No matching Knowledge Hub sources were found, so there is not enough documented information to answer.");
      const citations = search.results.map((item) => item.citation);
      const answer = search.results.map((item) => `Documented excerpt (${item.citation.documentTitle}; citation ${item.citation.citationId}): ${item.content}`).join("\n\n");
      return result(definition, "success", answer, citations);
    } catch {
      return timedOut
        ? result(definition, "error", "The specialist exceeded its configured time limit.", [], "TIMEOUT")
        : callerSignal?.aborted
          ? result(definition, "denied", "The specialist request was cancelled.", [], "CANCELLED")
          : result(definition, "error", "The specialist could not complete the request.", [], "RUNTIME_ERROR");
    } finally {
      if (timeout) clearTimeout(timeout);
      callerSignal?.removeEventListener("abort", abort);
    }
  }
}
