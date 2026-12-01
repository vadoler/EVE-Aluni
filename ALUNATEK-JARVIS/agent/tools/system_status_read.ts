import { defineTool } from "eve/tools";
import { z } from "zod";
import { executeApplicationTool } from "../../src/tools/application.js";
import { agentToolInputSchema } from "../../src/tools/agent-request-schema.js";
export default defineTool({
  description: "Read the foundation status through the JARVIS Tool Gateway.",
  inputSchema: agentToolInputSchema,
  outputSchema: z.object({
    status: z.enum(["success", "denied", "error"]),
    toolId: z.string().optional(), version: z.string().optional(),
    output: z.unknown().optional(), code: z.string().optional(), reasonCode: z.string().optional(),
  }),
  async execute(_input, context) {
    return executeApplicationTool(
      { toolId: "system.status.read", version: "1.0.0", input: {} },
      context.abortSignal,
    );
  },
});