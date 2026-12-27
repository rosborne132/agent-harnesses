export interface CliArgs {
  prompt: string;
  /** Always submit as a new request, ignoring REQUEST_ID. */
  fresh: boolean;
  requestId: string;
  /** True when the id came from REQUEST_ID (so a reused answer is worth a warning). */
  explicitRequestId: boolean;
}

export function newRequestId(now: number = Date.now()): string {
  return `cli-${now}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Parse `[--fresh] <prompt...>`; REQUEST_ID is honored unless `--fresh`. */
export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): CliArgs {
  const fresh = argv.includes("--fresh");
  const prompt = argv
    .filter((arg) => arg !== "--fresh")
    .join(" ")
    .trim();
  const fromEnv = !fresh && env.REQUEST_ID ? env.REQUEST_ID : undefined;
  return {
    prompt,
    fresh,
    requestId: fromEnv ?? newRequestId(),
    explicitRequestId: fromEnv !== undefined,
  };
}

/**
 * A submission that is already settled right after `submit()` returned was found by `requestId`, not created now:
 * a new one starts as queued or placed.
 */
export function wasReused(status: string): boolean {
  return status === "done" || status === "unanswered";
}

export function reusedWarning(requestId: string, status: string): string {
  return `warning: requestId "${requestId}" matched an existing ${status} submission; its stored result is returned and the model is not asked again. Unset REQUEST_ID or pass --fresh to run this prompt anew.`;
}
