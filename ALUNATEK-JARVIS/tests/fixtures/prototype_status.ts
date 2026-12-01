import { getPrototypeStatus } from "../../src/status.ts";
/** Legacy TASK 29 behavior retained only as a regression fixture. */
export const prototypeStatusFixture = Object.freeze({
  id: "prototype_status",
  execute: getPrototypeStatus,
});