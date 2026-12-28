import { createModels, createProvider, type Model, type Models } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";

export interface LocalModelConfig {
  baseUrl: string;
  modelId: string;
  /** Must match the --context-length the model was loaded with (`lms ps`). */
  contextWindow: number;
}

export const PROVIDER_ID = "lmstudio";

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): LocalModelConfig {
  return {
    baseUrl: env.LMSTUDIO_BASE_URL || "http://localhost:1234/v1",
    modelId: env.LMSTUDIO_MODEL || "qwen/qwen3.5-9b",
    contextWindow: Number(env.LMSTUDIO_CONTEXT_LENGTH) || 32768,
  };
}

/** A pi-ai `Models` with one provider: the LM Studio server (OpenAI-compatible chat completions). */
export function createLocalModels(config: LocalModelConfig): Models {
  const model: Model<"openai-completions"> = {
    id: config.modelId,
    name: `${config.modelId} (LM Studio)`,
    api: "openai-completions",
    provider: PROVIDER_ID,
    baseUrl: config.baseUrl,
    reasoning: false,
    input: ["text", "image"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: config.contextWindow,
    maxTokens: 4096,
    // Qwen3.5 thinks by default, even with `reasoning: false`, and can spend all of `maxTokens` doing it.
    samplingParams: { reasoning_effort: "none" },
    compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
  };
  const provider = createProvider({
    id: PROVIDER_ID,
    name: "LM Studio",
    baseUrl: config.baseUrl,
    // A dummy key is required: openai-completions throws "No API key" without one.
    auth: { apiKey: { name: "LM Studio", resolve: async () => ({ auth: { apiKey: "local" } }) } },
    models: [model],
    api: openAICompletionsApi(),
  });
  const models = createModels();
  models.setProvider(provider);
  return models;
}
