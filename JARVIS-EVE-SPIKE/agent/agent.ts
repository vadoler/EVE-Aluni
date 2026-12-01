import { defineAgent } from "eve";
import { mockModel } from "eve/evals";

export default defineAgent({
  model: mockModel({
    modelId: "jarvis-eve-spike-scripted-model",
    provider: "local-mock",
    respond: ({ lastUserMessage, toolResults }) => {
      if (toolResults.length === 0) {
        const invalid = lastUserMessage?.includes("invalid tool input") ?? false;
        return {
          toolCalls: [{
            name: "prototype_status",
            input: { scope: invalid ? "outside-prototype" : "local-prototype" },
          }],
        };
      }
      if (lastUserMessage?.includes("invalid tool input")) {
        return "The tool validation failure was returned to the agent.";
      }
      return `Prototype result: ${JSON.stringify(toolResults[0]?.output)}`;
    },
  }),
  defaultTools: false,
  tool: false,
});
