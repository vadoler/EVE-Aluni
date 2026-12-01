import { SpecialistError, type SpecialistDefinition, type SpecialistId } from "./contracts.ts";

const capabilities = new Set(["knowledge.search", "knowledge.summarize", "knowledge.compare", "knowledge.cite"]);
const allowedToolCatalog = new Set(["knowledge.search"]);
function nonEmpty(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0 && value === value.trim(); }
function validate(definition: unknown): asserts definition is SpecialistDefinition {
  if (typeof definition !== "object" || definition === null) throw new SpecialistError("INVALID_DEFINITION", "Specialist definition must be an object.");
  const d = definition as Record<string, unknown>;
  if (d.id !== "knowledge_specialist" || !/^\d+\.\d+\.\d+$/.test(String(d.version)) || !nonEmpty(d.name) || !nonEmpty(d.description) || !nonEmpty(d.role) || !nonEmpty(d.instructions) || !Array.isArray(d.capabilities) || !Array.isArray(d.restrictions)) throw new SpecialistError("INVALID_DEFINITION", "Specialist identity, text, capabilities, or restrictions are invalid.");
  if (d.capabilities.some((item) => typeof item !== "string" || !capabilities.has(item)) || d.restrictions.length === 0 || d.restrictions.some((item) => !nonEmpty(item))) throw new SpecialistError("INVALID_DEFINITION", "Specialist capabilities or restrictions are invalid.");
  const policy = d.toolPolicy as Record<string, unknown> | null; const runtime = d.runtime as Record<string, unknown> | null;
  if (!policy || policy.denyUnlistedTools !== true || !Array.isArray(policy.allowedToolIds) || policy.allowedToolIds.length === 0 || policy.allowedToolIds.some((id) => typeof id !== "string" || !allowedToolCatalog.has(id)) || new Set(policy.allowedToolIds).size !== policy.allowedToolIds.length) throw new SpecialistError("INVALID_DEFINITION", "Specialist must use an explicit, deny-by-default tool policy.");
  if (!runtime || !nonEmpty(runtime.modelId) || typeof runtime.timeoutMs !== "number" || !Number.isInteger(runtime.timeoutMs) || runtime.timeoutMs < 100 || runtime.timeoutMs > 120_000 || typeof runtime.maxSteps !== "number" || !Number.isInteger(runtime.maxSteps) || runtime.maxSteps < 1 || runtime.maxSteps > 8) throw new SpecialistError("INVALID_DEFINITION", "Specialist runtime limits are invalid.");
}
function clone(definition: SpecialistDefinition): SpecialistDefinition {
  return Object.freeze({ ...definition, capabilities: Object.freeze([...definition.capabilities]), toolPolicy: Object.freeze({ ...definition.toolPolicy, allowedToolIds: Object.freeze([...definition.toolPolicy.allowedToolIds]) }), restrictions: Object.freeze([...definition.restrictions]), runtime: Object.freeze({ ...definition.runtime }) });
}

/** Explicit in-process catalog. It carries configuration only and never exposes runtime handlers. */
export class SpecialistRegistry {
  readonly #definitions = new Map<SpecialistId, SpecialistDefinition>();
  #sealed = false;
  register(definition: SpecialistDefinition): void {
    if (this.#sealed) throw new SpecialistError("REGISTRY_SEALED", "Specialist registry is sealed.");
    validate(definition);
    if (this.#definitions.has(definition.id)) throw new SpecialistError("DUPLICATE_ID", "Specialist ID is already registered.");
    this.#definitions.set(definition.id, clone(definition));
  }
  seal(): void { this.#sealed = true; }
  resolve(id: string, version?: string): SpecialistDefinition {
    const definition = this.#definitions.get(id as SpecialistId);
    if (!definition) throw new SpecialistError("SPECIALIST_NOT_FOUND", "Specialist is not registered.");
    if (version !== undefined && definition.version !== version) throw new SpecialistError("VERSION_NOT_FOUND", "Specialist version is not registered.");
    return clone(definition);
  }
  list(): readonly SpecialistDefinition[] { return Object.freeze([...this.#definitions.values()].map(clone)); }
  assertToolAllowed(id: string, toolId: string): void {
    const definition = this.resolve(id);
    if (!definition.toolPolicy.allowedToolIds.includes(toolId)) throw new SpecialistError("TOOL_NOT_ALLOWED", "Tool is not allowed for this specialist.");
  }
}
