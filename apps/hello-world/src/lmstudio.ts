import type { LocalModelConfig } from "./model.ts";

export interface LmStudioHealth {
  reachable: boolean;
  modelLoaded: boolean;
  /** Context length the model is loaded with, from LM Studio. */
  loadedContext?: number;
  configuredContext: number;
  /** False when the loaded context differs from the configured `contextWindow` (breaks compaction thresholds). */
  contextMatches?: boolean;
  problems: string[];
  fix?: string;
}

interface NativeModel {
  id: string;
  state?: string;
  loaded_context_length?: number;
}

/** LM Studio's native model list (reports `state` and `loaded_context_length`; `/v1/models` lists only what is downloaded). */
function nativeModelsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/v1\/?$/, "")}/api/v0/models`;
}

export async function checkLmStudio(
  config: LocalModelConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<LmStudioHealth> {
  const base: LmStudioHealth = {
    reachable: false,
    modelLoaded: false,
    configuredContext: config.contextWindow,
    problems: [],
  };
  let models: NativeModel[];
  try {
    const response = await fetchImpl(nativeModelsUrl(config.baseUrl), {
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    models = ((await response.json()) as { data?: NativeModel[] }).data ?? [];
  } catch (error) {
    return {
      ...base,
      problems: [`LM Studio is not reachable at ${config.baseUrl} (${String(error)}).`],
      fix: "~/.lmstudio/bin/lms server start",
    };
  }
  const model = models.find((entry) => entry.id === config.modelId);
  if (model?.state !== "loaded") {
    return {
      ...base,
      reachable: true,
      problems: [`Model ${config.modelId} is not loaded in LM Studio.`],
      fix: `~/.lmstudio/bin/lms load ${config.modelId} --yes --context-length ${config.contextWindow}`,
    };
  }
  const loadedContext = model.loaded_context_length;
  const contextMatches =
    loadedContext === undefined ? undefined : loadedContext === config.contextWindow;
  const problems =
    contextMatches === false
      ? [
          `Loaded context is ${loadedContext} but LMSTUDIO_CONTEXT_LENGTH is ${config.contextWindow}. Reload with --context-length or change the env var.`,
        ]
      : [];
  return {
    ...base,
    reachable: true,
    modelLoaded: true,
    loadedContext,
    contextMatches,
    problems,
    fix:
      problems.length > 0
        ? `~/.lmstudio/bin/lms unload --all && ~/.lmstudio/bin/lms load ${config.modelId} --yes --context-length ${config.contextWindow}`
        : undefined,
  };
}
