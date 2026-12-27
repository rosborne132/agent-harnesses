/**
 * Dev smoke test, not part of `pnpm test`: launches the real stdio MCP server as a child process and drives it with
 * an MCP client against the live LM Studio model. Run: pnpm --filter @agent-harnesses/hello-world mcp:smoke
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const stateDir = mkdtempSync(join(tmpdir(), "hello-mcp-"));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(import.meta.dirname, "mcp.ts")],
  env: { ...process.env, AGENT_STATE_DIR: stateDir } as Record<string, string>,
  stderr: "inherit",
});
const client = new Client({ name: "smoke", version: "0" });

function parse(result: Awaited<ReturnType<Client["callTool"]>>) {
  const content = result.content as { text: string }[];
  return JSON.parse(content[0]?.text ?? "null");
}

try {
  await client.connect(transport);
  console.log("tools:", (await client.listTools()).tools.map((tool) => tool.name).join(", "));

  const health = parse(await client.callTool({ name: "hello_health", arguments: {} }));
  console.log("health:", JSON.stringify(health));
  if (!health.modelLoaded)
    throw new Error(`model not ready: ${health.problems?.join(" ")} Fix: ${health.fix}`);

  const submitted = parse(
    await client.callTool({
      name: "hello_submit_task",
      arguments: {
        prompt: "Use the add tool to compute 17 + 25, then tell me the result.",
        taskId: "smoke-1",
      },
    }),
  );
  console.log("submitted:", JSON.stringify(submitted));

  // Poll like Claude Code would: short waits until the task settles.
  let status = { status: "queued" } as { status: string; answer?: string };
  for (let i = 0; i < 12 && !["done", "unanswered"].includes(status.status); i++) {
    status = parse(
      await client.callTool({
        name: "hello_get_status",
        arguments: { submissionId: submitted.submissionId, waitMs: 20_000 },
      }),
    );
    console.log(`poll ${i + 1}:`, status.status);
  }
  console.log("answer:", status.answer);

  const again = parse(
    await client.callTool({
      name: "hello_submit_task",
      arguments: { prompt: "ignored: same taskId", taskId: "smoke-1" },
    }),
  );
  console.log("resubmit reused:", again.reused);
  if (status.status !== "done") process.exitCode = 1;
} finally {
  await client.close();
  rmSync(stateDir, { recursive: true, force: true });
}
