import { defineEval } from "eve/evals";

export default defineEval({
  async test(t) {
    const turn = await t.send("Check status with invalid tool input.");
    turn.succeeded();
    turn.messageIncludes("validation failure was returned");
  },
});
