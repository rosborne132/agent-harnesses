import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
  type ConversationId,
  configure,
  defineDoc,
  type ModelRef,
  type SubmissionId,
} from "@earendil-works/pi-durable";
import { answerText, type OpenedHarness } from "./harness.ts";

/** Durable map taskId -> conversationId, so one task id always means one conversation (and survives restarts). */
const TaskIndex = defineDoc<{ conversations: Record<string, number> }>({
  kind: "hello.task-index",
  version: 1,
  scope: "session",
  initial: () => ({ conversations: {} }),
  checkpointWhen: () => false,
});

export type TaskState = "queued" | "placed" | "done" | "unanswered" | "not_found";

export interface SubmitResult {
  taskId: string;
  conversationId: string;
  submissionId: string;
  /** True when the task id already existed and a settled result was returned instead of asking the model again. */
  reused: boolean;
}

export interface StatusResult {
  status: TaskState;
  answer?: string;
  reason?: string;
  conversationId?: string;
}

const POLL_MS = 250;
const SETTLED = new Set(["done", "unanswered"]);

/** One conversation per task; the submission id is the handle clients poll. */
export class TaskService {
  readonly #harness: OpenedHarness["harness"];
  readonly #model: ModelRef;

  constructor(harness: OpenedHarness["harness"], model: ModelRef) {
    this.#harness = harness;
    this.#model = model;
  }

  /** Submission ids are numbers internally and strings on the wire; a malformed id is simply not found. */
  async #lookup(submissionId: string) {
    const numeric = Number(submissionId);
    if (!Number.isInteger(numeric)) return undefined;
    return this.#harness.submission(numeric as SubmissionId, context);
  }

  async submit(prompt: string, taskId: string): Promise<SubmitResult> {
    const conversationId = await this.#harness.commit(async (tx) => {
      const index = await tx.doc(TaskIndex);
      const existing = index.conversations[taskId];
      if (existing !== undefined) return existing;
      const created = await tx.createConversation({ ownership: { kind: "ownerless" } });
      await configure(tx, created.id, { model: this.#model, maxTurns: 6 });
      index.conversations[taskId] = created.id;
      return created.id;
    }, context);
    const conversation = await this.#harness.conversation(
      conversationId as ConversationId,
      context,
    );
    if (!conversation) throw new Error(`conversation ${conversationId} not found`);
    const submission = await conversation.submit(
      { type: "input", content: prompt, requestId: taskId },
      context,
    );
    const { status } = await submission.status(context);
    return {
      taskId,
      conversationId: String(conversationId),
      submissionId: String(submission.id),
      reused: SETTLED.has(status),
    };
  }

  /** Current state; with `waitMs`, polls until the submission settles or the wait runs out. */
  async status(submissionId: string, waitMs = 0): Promise<StatusResult> {
    const submission = await this.#lookup(submissionId);
    if (!submission) return { status: "not_found" };
    let record = await submission.status(context);
    const deadline = Date.now() + waitMs;
    while (!SETTLED.has(record.status) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      record = await submission.status(context);
    }
    const conversationId = record.conversationId;
    const id = String(conversationId);
    if (record.status === "done" && record.type === "input") {
      const conversation = await this.#harness.conversation(conversationId, context);
      const answer = conversation ? await answerText(conversation, record) : undefined;
      return { status: "done", answer, conversationId: id };
    }
    if (record.status === "unanswered") {
      return { status: "unanswered", reason: record.reason, conversationId: id };
    }
    return { status: record.status as TaskState, conversationId: id };
  }

  /** Withdraw a queued submission, or stop the run if it already started. */
  async abort(submissionId: string): Promise<"aborted" | "stopped" | "settled" | "not_found"> {
    const submission = await this.#lookup(submissionId);
    if (!submission) return "not_found";
    const result = await submission.abort(context);
    if (result !== "already_placed") return result === "aborted" ? "aborted" : "settled";
    const { conversationId } = await submission.status(context);
    const conversation = await this.#harness.conversation(conversationId, context);
    await conversation?.abort(context);
    return "stopped";
  }
}
