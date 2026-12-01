import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Return the fixed status of this isolated Eve prototype.",
  inputSchema: z.object({ scope: z.literal("local-prototype") }),
  async execute() {
    return { status: "EVE_SPIKE_OK", scope: "isolated-local-prototype" };
  },
});
