import assert from "node:assert/strict";
import test from "node:test";
import { getPrototypeStatus } from "../../src/status.ts";

test("prototype status is deterministic and side-effect free", () => {
  const first = getPrototypeStatus();
  const second = getPrototypeStatus();
  assert.deepEqual(first, {
    status: "JARVIS_FOUNDATION_OK",
    scope: "isolated-local-foundation",
  });
  assert.deepEqual(second, first);
});
