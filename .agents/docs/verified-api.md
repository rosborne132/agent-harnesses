# Verified API

Names and behavior confirmed against installed `@earendil-works/*@1.12.0` types and real runs (hello-world, 2026-12-26).
Prefer this over `pi-durable.md` (condensed from the README) when they differ. Add to it when you verify more.

## Imports that compile

```typescript
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
  createModels,
  createProvider,
  fauxProvider,
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  type Model,
  type Models,
} from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import {
  AssistantEntry,
  createRegistry,
  defineExtension,
  defineTool,
  section,
  Harness,
  MemoryStorage,
  type Conversation,
  type ModelRef,
  type SettledSubmissionRecord,
  type Storage,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { num, obj, str } from "@earendil-works/pi-schema";
```

`pi-durable` subpath exports: `./env`, `./env/node`, `./codemode`, `./tool-search`, `./tools`, `./images*`,
`./storage/{memory,indexeddb,jsonl,jsonl/node,store,sqlite,sqlite/node,sqlite/cloudflare}`, `./testing`.

## Confirmed behavior

- `Harness.open(storage, { models, registry, onReport? }, context)`; `registry.install(extension)`.
- `harness.root(context, { agent: { model: { provider, modelId }, maxTurns } })` returns the same root conversation after a reopen.
- `harness.resume()` after open; `harness.close(context)`; `harness.usage(context)` returns `{ models: { "provider/model": {input, output, totalTokens, ...} } }`.
- `root.submit({ type: "input", content, requestId?, whenBusy?: "steer" | "followUp" | "reject" }, context)`
  (note `followUp`, not the README's `follow-up`). `await submission.wait(context)` returns `{ status: "done" | "unanswered", answer, reason, ... }`.
- Same `requestId` after a restart returns the same `submission.id` and does not call the model again.
- Answer text: `root.commit((tx) => tx.entry(AssistantEntry, settled.answer), context)`, then `entry.model[0]` is an assistant
  message whose `content` blocks have `type: "text"` (also `thinking`, `toolCall`).
- `defineTool({ name, description, parameters: obj({...}), replay: "safe", execute: async (args) => ({ output: [{ type: "text", text }] }) })`;
  `args` is typed from the pi-schema parameters. `defineExtension({ name, sections, tools })`.
- `MemoryStorage` for tests; `await openNodeSqliteStorage(file)` for real runs (emits an `ExperimentalWarning` for `node:sqlite`).
- Usage counts reasoning tokens separately (`reasoning`), with cost 0 for local models.

## Local model (LM Studio) specifics

- `createProvider` auth must return a dummy key: `resolve: async () => ({ auth: { apiKey: "local" } })`. The README's `{ auth: {} }` fails.
- Real run: tool call (`add`) then answer, ~13 s, ~1000 tokens, `qwen/qwen3.5-9b` at context 32768.
- Kill -9 mid-run, rerun with the same `REQUEST_ID`: the submission resumed and answered.

## Tooling gotchas

- pnpm blocks `protobufjs`'s install script (`ERR_PNPM_IGNORED_BUILDS`); denied once with `pnpm approve-builds '!protobufjs'`.
- With the 9B model loaded on 16 GB, memory gets tight: `tsc` and Vitest can stall or time out. Unload the model
  (`lms unload --all`) when running `pnpm validate`, and load it only for real runs.
- Faux provider: `fauxProvider()`, `faux.setResponses([...])`, `faux.getModel()` (has `.provider`, `.id`), `faux.state.callCount`.

## Added while building the MCP server

- IDs are numbers: `ConversationId` and `SubmissionId` are branded `number`s. Send them as strings on the wire and
  `Number()` them back (reject non-integers).
- `harness.submission(id)` and `harness.conversation(id)` re-acquire handles; `submission.status(context)` returns the
  record, which carries `conversationId`, so a submission id alone is enough to find its conversation.
- `requestId` is scoped to the conversation, not global. For one conversation per task, map taskId to conversationId yourself.
- Session-scoped doc: `defineDoc({ kind, version, scope: "session", initial, checkpointWhen })` (no `history`/`fork`);
  read/write in a commit with `await tx.doc(Token)`.
- Create a conversation in a commit: `const c = await tx.createConversation({ ownership: { kind: "ownerless" } })`, then
  `await configure(tx, c.id, { model, maxTurns })` (`configure` is exported from pi-durable). `createConversation` has no `agent` option in `tx`.
- `submission.abort(context)` returns `"aborted" | "already_placed" | "settled"`; for `already_placed` call `conversation.abort(context)`.
- LM Studio: `GET /api/v0/models` reports `state: "loaded"` and `loaded_context_length`; `/v1/models` lists everything downloaded.
- MCP SDK 1.32.3: `McpServer.registerTool(name, { description, inputSchema: { zodShape }, annotations }, handler)`;
  test with `InMemoryTransport.createLinkedPair()` + `Client`; real stdio with `StdioClientTransport`.

## Added while building research-learning notes

- Conversation doc: `defineDoc({ kind, version, scope: "conversation", history: "latest" | "rewindable", fork: "current" | "initial" | "asOf", initial, checkpointWhen })`;
  in a commit `await tx.doc(Token, conversationId)` (creates it from `initial()` if absent, so check the id first).
- Read without writing: `await harness.snapshot(Token, context)` for session docs,
  `harness.snapshot(Token, conversationId, context)` for conversation docs; `undefined` when absent. No registration needed.
- One-shot completion outside a harness: `models.completeSimple(model, { systemPrompt, messages }, { signal })`;
  check `stopReason` for `"error"`/`"aborted"`.
