import { defineEval } from "eve/evals";

export default defineEval({
  async test(t) {
    const turn = await t.send("Report the local foundation status.");
    turn.succeeded();
    turn.calledTool("system_status_read", { count: 1 });
    turn.messageIncludes("JARVIS_FOUNDATION_OK");
  },
});