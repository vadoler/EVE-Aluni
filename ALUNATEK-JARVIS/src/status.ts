export interface PrototypeStatus {
  status: "JARVIS_FOUNDATION_OK";
  scope: "isolated-local-foundation";
}

export function getPrototypeStatus(): PrototypeStatus {
  return {
    status: "JARVIS_FOUNDATION_OK",
    scope: "isolated-local-foundation",
  };
}
