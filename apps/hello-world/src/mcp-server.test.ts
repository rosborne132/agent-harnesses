import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import type { LmStudioHealth } from "@agent-harnesses/core";
import { createMcpServer } from "./mcp-server.ts";

const healthy: LmStudioHealth = {
  reachable: true,
  modelLoaded: true,
  loadedContext: 32768,
  configuredContext: 32768,
  contextMatches: true,
  problems: [],
};

async function connect(health: LmStudioHealth = healthy) {
  const service = {
    submit: vi.fn(async (_prompt: string, taskId: string) => ({
      taskId,
      conversationId: "1",
      submissionId: "7",
      reused: false,
    })),
    status: vi.fn(async (id: string) =>
      id === "7" ? { status: "done" as const, answer: "42" } : { status: "not_found" as const },
    ),
    abort: vi.fn(async () => "aborted" as const),
  };
  const server = createMcpServer({ service, health: async () => health });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, service };
}

function textOf(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const content = result.content as { type: string; text: string }[];
  return content[0]?.text ?? "";
}

describe("hello-world MCP server", () => {
  it("lists the four tools", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "hello_abort_task",
      "hello_get_status",
      "hello_health",
      "hello_submit_task",
    ]);
  });

  it("submits a task with the given taskId", async () => {
    const { client, service } = await connect();
    const result = await client.callTool({
      name: "hello_submit_task",
      arguments: { prompt: "add 1 and 2", taskId: "job-1" },
    });
    expect(result.isError).toBe(false);
    expect(JSON.parse(textOf(result))).toMatchObject({ taskId: "job-1", submissionId: "7" });
    expect(service.submit).toHaveBeenCalledWith("add 1 and 2", "job-1");
  });

  it("generates a taskId when omitted", async () => {
    const { client, service } = await connect();
    await client.callTool({ name: "hello_submit_task", arguments: { prompt: "hi" } });
    expect(service.submit).toHaveBeenCalledWith("hi", expect.stringMatching(/^task-/));
  });

  it("refuses to submit when LM Studio or the model is down, without queuing", async () => {
    const down: LmStudioHealth = {
      ...healthy,
      reachable: true,
      modelLoaded: false,
      problems: ["Model qwen/qwen3.5-9b is not loaded in LM Studio."],
      fix: "lms load ...",
    };
    const { client, service } = await connect(down);
    const result = await client.callTool({
      name: "hello_submit_task",
      arguments: { prompt: "hi" },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("not loaded");
    expect(service.submit).not.toHaveBeenCalled();
  });

  it("submits but warns on a context mismatch", async () => {
    const mismatch: LmStudioHealth = {
      ...healthy,
      loadedContext: 14244,
      contextMatches: false,
      problems: ["Loaded context is 14244 but LMSTUDIO_CONTEXT_LENGTH is 32768."],
    };
    const { client } = await connect(mismatch);
    const result = await client.callTool({
      name: "hello_submit_task",
      arguments: { prompt: "hi" },
    });
    expect(result.isError).toBe(false);
    expect(JSON.parse(textOf(result)).warnings[0]).toContain("14244");
  });

  it("returns status with the answer, and flags not_found as an error", async () => {
    const { client } = await connect();
    const done = await client.callTool({
      name: "hello_get_status",
      arguments: { submissionId: "7" },
    });
    expect(JSON.parse(textOf(done))).toMatchObject({ status: "done", answer: "42" });
    const missing = await client.callTool({
      name: "hello_get_status",
      arguments: { submissionId: "9" },
    });
    expect(missing.isError).toBe(true);
  });

  it("rejects a waitMs above the cap", async () => {
    const { client } = await connect();
    const result = await client.callTool({
      name: "hello_get_status",
      arguments: { submissionId: "7", waitMs: 60_000 },
    });
    expect(result.isError).toBe(true);
  });

  it("aborts a task", async () => {
    const { client, service } = await connect();
    const result = await client.callTool({
      name: "hello_abort_task",
      arguments: { submissionId: "7" },
    });
    expect(JSON.parse(textOf(result))).toEqual({ result: "aborted" });
    expect(service.abort).toHaveBeenCalledWith("7");
  });
});
