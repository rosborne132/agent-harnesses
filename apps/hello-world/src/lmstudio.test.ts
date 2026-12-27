import { describe, expect, it } from "vitest";
import { checkLmStudio } from "./lmstudio.ts";
import type { LocalModelConfig } from "./model.ts";

const config: LocalModelConfig = {
  baseUrl: "http://localhost:1234/v1",
  modelId: "qwen/qwen3.5-9b",
  contextWindow: 32768,
};

function fetchReturning(data: unknown, ok = true): typeof fetch {
  return (async () => ({
    ok,
    status: ok ? 200 : 500,
    json: async () => data,
  })) as unknown as typeof fetch;
}

describe("checkLmStudio", () => {
  it("is healthy when the model is loaded at the configured context", async () => {
    const health = await checkLmStudio(
      config,
      fetchReturning({
        data: [{ id: "qwen/qwen3.5-9b", state: "loaded", loaded_context_length: 32768 }],
      }),
    );
    expect(health).toMatchObject({
      reachable: true,
      modelLoaded: true,
      contextMatches: true,
      problems: [],
    });
  });

  it("flags a context mismatch with a reload command", async () => {
    const health = await checkLmStudio(
      config,
      fetchReturning({
        data: [{ id: "qwen/qwen3.5-9b", state: "loaded", loaded_context_length: 14244 }],
      }),
    );
    expect(health.modelLoaded).toBe(true);
    expect(health.contextMatches).toBe(false);
    expect(health.problems[0]).toContain("14244");
    expect(health.fix).toContain("--context-length 32768");
  });

  it("reports a downloaded but unloaded model", async () => {
    const health = await checkLmStudio(
      config,
      fetchReturning({ data: [{ id: "qwen/qwen3.5-9b", state: "not-loaded" }] }),
    );
    expect(health).toMatchObject({ reachable: true, modelLoaded: false });
    expect(health.fix).toContain("lms load");
  });

  it("reports an unreachable server", async () => {
    const failing = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    const health = await checkLmStudio(config, failing);
    expect(health.reachable).toBe(false);
    expect(health.fix).toContain("server start");
  });

  it("reports an HTTP error as unreachable", async () => {
    const health = await checkLmStudio(config, fetchReturning({}, false));
    expect(health.reachable).toBe(false);
  });
});
