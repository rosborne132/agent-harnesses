/** Terminal front end: renders session events and turns typed lines into session calls. */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resolvePath } from "./files.ts";
import type { Session, SessionEvent } from "./session.ts";

export interface ChatIo {
  /** The next line the learner types; `undefined` when input ends. */
  ask(prompt: string): Promise<string | undefined>;
  print(text: string): void;
  /** A signal that the learner can abort while one step runs. */
  signal?(): AbortSignal;
}

const HELP = `Type a number to pick an area, or type your own question.
  e            explain the last answer back
  /add PATH    learn from your own PDF, text file or image
  /mine TEXT   write the "In my words" part of the note
  /note        show the note
  /export      write the note to a .md file
  /help        this help
  /quit        leave`;

/** Web and model text must not be able to drive the terminal with escape codes. */
function printable(text: string): string {
  // Keeps tabs and newlines, drops every other control character.
  return text.replaceAll(/[^\P{Cc}\t\n]/gu, "");
}

export function createRenderer(print: ChatIo["print"]) {
  let areas: string[] = [];
  const emit = (event: SessionEvent): void => {
    switch (event.type) {
      case "status":
        print(printable(`… ${event.text}`));
        break;
      case "answer": {
        const sources = event.sources.map((s, i) => `  [${i + 1}] ${s.title}\n      ${s.url}`);
        print(printable(`\n== ${event.title} ==\n${event.text}\n\n${sources.join("\n")}`));
        break;
      }
      case "options": {
        areas = event.areas;
        const lines = [...areas, "Other (type your own question)"].map(
          (area, index) => `  ${index + 1}. ${area}`,
        );
        print(
          printable(
            `\nWhat next?\n${lines.join("\n")}\n  e. Explain it back   /help for more, /quit to stop`,
          ),
        );
        break;
      }
      case "feedback":
        print(printable(`\n${event.text}`));
        break;
      case "noteUpdated": {
        const read = event.worthReading;
        print(
          printable(
            `\nNote updated.${read ? ` Worth reading yourself: ${read.title} ${read.url}` : ""}`,
          ),
        );
        break;
      }
    }
  };
  return { emit, areas: () => areas };
}

export interface ChatOptions {
  session: Session;
  io: ChatIo;
  renderer: ReturnType<typeof createRenderer>;
  exportDir: string;
  /** Where relative `/add` paths start; the current directory by default. */
  baseDir?: string;
  topic?: string;
}

export async function runChat(options: ChatOptions): Promise<void> {
  const { session, io } = options;
  const topic = options.topic || (await io.ask("Topic to learn: "))?.trim();
  if (!topic) return;
  const { title, hasOverview } = await session.open(topic);
  await step(io, () => start(options, title, hasOverview));
  for (;;) {
    const line = (await io.ask("\n> "))?.trim();
    if (line === undefined || line === "/quit") return;
    if (line) await step(io, (signal) => handle(options, line, signal));
  }
}

/** A failed or aborted step is reported; the chat carries on. */
async function step(io: ChatIo, run: (signal?: AbortSignal) => Promise<void>): Promise<void> {
  try {
    await run(io.signal?.());
  } catch (error) {
    io.print(printable(`Error: ${error instanceof Error ? error.message : String(error)}`));
  }
}

async function start(
  { session, io }: ChatOptions,
  title: string,
  hasOverview: boolean,
): Promise<void> {
  if (!hasOverview) {
    const known = await io.ask(`What do you already know about ${title}? (Enter to skip) `);
    await session.orient(known?.trim() ?? "", io.signal?.());
    return;
  }
  await io.ask(`What do you remember about ${title}? (Enter to see the note) `);
  io.print(printable(await session.markdown()));
  await session.suggest(io.signal?.());
}

async function handle(options: ChatOptions, line: string, signal?: AbortSignal): Promise<void> {
  const { session, io, renderer } = options;
  const [command = "", ...rest] = line.split(" ");
  const argument = rest.join(" ").trim();
  if (command === "/help") return io.print(HELP);
  if (command === "/note") return io.print(printable(await session.markdown()));
  if (command === "/add") {
    if (!argument) return io.print("Usage: /add path/to/file.pdf");
    return session.addFile(resolvePath(argument, options.baseDir ?? process.cwd()), signal);
  }
  if (command === "/mine") {
    if (!argument) return io.print("Usage: /mine your own explanation");
    return session.setInMyWords(argument);
  }
  if (command === "/export") {
    await mkdir(options.exportDir, { recursive: true });
    const file = join(options.exportDir, `${session.slug}.md`);
    await writeFile(file, await session.markdown());
    return io.print(`Wrote ${file}`);
  }
  if (command.startsWith("/")) return io.print(HELP);
  if (line.toLowerCase() === "e") {
    const explanation = (await io.ask("Explain it in your own words: "))?.trim();
    if (explanation) await session.explainBack(explanation, signal);
    return;
  }
  const areas = renderer.areas();
  let question = line;
  if (/^\d+$/.test(line)) {
    const choice = Number(line);
    if (choice === areas.length + 1) question = (await io.ask("Your question: "))?.trim() ?? "";
    else question = areas[choice - 1] ?? "";
    if (!question) return io.print("Pick a listed number or type a question.");
  }
  await session.dig(question, signal);
}
