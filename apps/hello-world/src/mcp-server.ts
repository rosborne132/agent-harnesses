import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { LmStudioHealth } from "@agent-harnesses/core";
import type { TaskService } from "./tasks.ts";

export const MAX_WAIT_MS = 25_000;

export interface McpDeps {
  service: Pick<TaskService, "submit" | "status" | "abort">;
  health: () => Promise<LmStudioHealth>;
}

function json(value: unknown, isError = false) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }], isError };
}

/**
 * MCP tools for the hello-world harness. `submit` returns at once; clients poll `get_status`.
 * Never write to stdout from here: with the stdio transport it is the protocol channel.
 */
export function createMcpServer({ service, health }: McpDeps): McpServer {
  const server = new McpServer({ name: "hello-world", version: "0.1.0" });

  server.registerTool(
    "hello_health",
    {
      description:
        "Check that LM Studio is reachable, the qwen model is loaded, and its context length matches the harness config.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      const result = await health();
      return json(result, !result.reachable || !result.modelLoaded);
    },
  );

  server.registerTool(
    "hello_submit_task",
    {
      description:
        "Start a task on the local hello-world agent (it has `greet` and `add` tools). Returns immediately with a submissionId; poll hello_get_status. Reusing a taskId returns the stored result instead of asking the model again.",
      inputSchema: {
        prompt: z.string().min(1).describe("What to ask the local agent."),
        taskId: z
          .string()
          .min(1)
          .optional()
          .describe("Idempotency key and conversation name. Omit for a new task each call."),
      },
    },
    async ({ prompt, taskId }) => {
      const status = await health();
      if (!status.reachable || !status.modelLoaded) return json(status, true);
      const result = await service.submit(prompt, taskId ?? `task-${randomUUID()}`);
      const warnings = status.problems;
      return json(warnings.length > 0 ? { ...result, warnings } : result);
    },
  );

  server.registerTool(
    "hello_get_status",
    {
      description:
        "Get a task's status: queued, placed (running), done (with the answer), unanswered (with a reason), or not_found. Optionally wait up to waitMs for it to settle.",
      inputSchema: {
        submissionId: z.string().min(1),
        waitMs: z
          .number()
          .int()
          .min(0)
          .max(MAX_WAIT_MS)
          .default(0)
          .describe(`Wait this long for completion (max ${MAX_WAIT_MS}).`),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ submissionId, waitMs }) => {
      const result = await service.status(submissionId, waitMs);
      return json(result, result.status === "not_found");
    },
  );

  server.registerTool(
    "hello_abort_task",
    {
      description: "Cancel a queued task, or stop a running one.",
      inputSchema: { submissionId: z.string().min(1) },
    },
    async ({ submissionId }) => {
      const result = await service.abort(submissionId);
      return json({ result }, result === "not_found");
    },
  );

  return server;
}
