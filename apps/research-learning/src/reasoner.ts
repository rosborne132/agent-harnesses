import { createModels } from "@earendil-works/pi-ai";
import { googleProvider } from "@earendil-works/pi-ai/providers/google";
import type { Llm } from "./llm.ts";

const DEFAULT_MODEL = "gemini-4-hydrogen";

/**
 * The hosted model that writes explanations, or `undefined` to stay local. pi-ai reads `GEMINI_API_KEY` from the
 * process environment when it makes a request.
 */
export function createReasoner(env: NodeJS.ProcessEnv): Llm | undefined {
  if (!env.GEMINI_API_KEY) return undefined;
  const models = createModels();
  models.setProvider(googleProvider());
  const id = env.REASONING_MODEL || DEFAULT_MODEL;
  const model = models.getModel("google", id);
  if (!model) throw new Error(`REASONING_MODEL "${id}" is not a Google model that pi-ai knows.`);
  return { models, model, reasoning: "medium" };
}
