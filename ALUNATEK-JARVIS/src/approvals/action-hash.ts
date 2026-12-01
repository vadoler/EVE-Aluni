import { createHash } from "node:crypto";
import { ApprovalError } from "./contracts.ts";

function canonicalize(value: unknown, seen = new Set<object>()): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new ApprovalError("INVALID_REQUEST", "Approval arguments are not canonicalizable.");
    seen.add(value);
    const result = "[" + value.map((item) => canonicalize(item, seen)).join(",") + "]";
    seen.delete(value);
    return result;
  }
  if (typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    if (seen.has(value)) throw new ApprovalError("INVALID_REQUEST", "Approval arguments are not canonicalizable.");
    seen.add(value);
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.some((key) => typeof key !== "string")) throw new ApprovalError("INVALID_REQUEST", "Approval arguments are not canonicalizable.");
    const entries = (ownKeys as string[]).map((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor?.enumerable || !("value" in descriptor)) throw new ApprovalError("INVALID_REQUEST", "Approval arguments must be plain JSON data.");
      return [key, descriptor.value] as const;
    }).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
    const result = "{" + entries.map(([key, item]) => {
      if (item === undefined) throw new ApprovalError("INVALID_REQUEST", "Undefined approval arguments are not canonicalizable.");
      return JSON.stringify(key) + ":" + canonicalize(item, seen);
    }).join(",") + "}";
    seen.delete(value);
    return result;
  }
  throw new ApprovalError("INVALID_REQUEST", "Approval arguments must contain only JSON values.");
}

export function canonicalActionHash(input: Readonly<{ toolId: string; version: string; action: string; arguments: unknown }>): string {
  const canonical = canonicalize({ toolId: input.toolId, version: input.version, action: input.action, arguments: input.arguments });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}
export function hashApprovalNonce(nonce: string): string {
  return createHash("sha256").update(nonce, "utf8").digest("hex");
}
