export type SpecialistId = "knowledge_specialist";
export type SpecialistCapability = "knowledge.search" | "knowledge.summarize" | "knowledge.compare" | "knowledge.cite";
export type SpecialistCapabilities = readonly SpecialistCapability[];
export type SpecialistToolPolicy = Readonly<{ allowedToolIds: readonly string[]; denyUnlistedTools: true }>;
export type SpecialistRuntimeConfig = Readonly<{ modelId: string; timeoutMs: number; maxSteps: number }>;

export type SpecialistDefinition = Readonly<{
  id: SpecialistId;
  version: string;
  name: string;
  description: string;
  role: string;
  instructions: string;
  capabilities: SpecialistCapabilities;
  toolPolicy: SpecialistToolPolicy;
  restrictions: readonly string[];
  runtime: SpecialistRuntimeConfig;
}>;

export type SpecialistErrorCode = "INVALID_DEFINITION" | "DUPLICATE_ID" | "REGISTRY_SEALED" | "SPECIALIST_NOT_FOUND" | "VERSION_NOT_FOUND" | "TOOL_NOT_ALLOWED";
export class SpecialistError extends Error {
  readonly code: SpecialistErrorCode;
  constructor(code: SpecialistErrorCode, message: string) { super(message); this.name = "SpecialistError"; this.code = code; }
}
