import { defineEval } from "eve/evals";

export default defineEval({
  async test(t) {
    const turn = await t.send("Check the isolated prototype status.");
    turn.succeeded();
    turn.calledTool("prototype_status", {
      count: 1,
      output: { status: "EVE_SPIKE_OK", scope: "isolated-local-prototype" },
    });
    turn.messageIncludes("EVE_SPIKE_OK");
  },
});
