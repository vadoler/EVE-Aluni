import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";
import { mockModel } from "eve/evals";

const GEMINI_MODEL_ID = "gemini-3.8-flash";

const evaluationModel = mockModel({
  modelId: "alunatek-jarvis-eval-only-mock",
  provider: "local-eval-only",
  respond: ({ toolResults }) => {
    if (toolResults.length === 0) {
      return { toolCalls: [{ name: "system_status_read", input: {} }] };
    }
    return "Evaluation fixture result: " + JSON.stringify(toolResults[0]?.output);
  },
});

function isNonProductionEval(): boolean {
  return process.env.JARVIS_EVAL_MODE === "1" &&
    process.env.JARVIS_ENVIRONMENT === "test" &&
    process.env.NODE_ENV !== "production" &&
    process.env.VERCEL_ENV !== "production";
}

function geminiModel() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey?.trim()) {
    throw new Error("Gemini configuration is missing: set GEMINI_API_KEY.");
  }
  return createGoogleGenerativeAI({ apiKey })(GEMINI_MODEL_ID);
}

export default defineAgent({
  model: defineDynamic(() => isNonProductionEval()
    ? { model: evaluationModel, modelContextWindowTokens: 1_000_000 }
    : geminiModel()),
  defaultTools: false,
  tool: false,
});