import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { extractJson } from "./json.ts";
import { composeMessage } from "./opencode.ts";
import { detect, run } from "./process.ts";
import { withJsonRetry } from "./retry.ts";
import type { AgentRunner, Availability, TurnRequest, TurnResult } from "./types.ts";

// Flags verified against codex-cli 0.164.0 help output. The JSONL event shapes parsed
// below still need a live check once Codex is logged in.

export interface CodexOptions {
  workdir: string;
  model?: string;
  bin?: string;
  timeoutMs?: number;
}

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);

export function codexArgs(req: TurnRequest, opts: { model?: string; schemaFile?: string }): string[] {
  const flags = ["--json", "--skip-git-repo-check", "--ignore-user-config"];
  if (opts.model) flags.push("-m", opts.model);
  if (opts.schemaFile) flags.push("--output-schema", opts.schemaFile);
  for (const file of req.files ?? []) {
    // The `=` form keeps the multi-value --image option from swallowing the prompt.
    if (IMAGE_EXTENSIONS.has(extname(file).toLowerCase())) flags.push(`--image=${file}`);
  }
  const prompt = composeMessage(req);
  // A resumed session keeps the sandbox it started with; `resume` takes no --sandbox flag.
  return req.sessionId
    ? ["exec", "resume", ...flags, req.sessionId, prompt]
    : ["exec", "--sandbox", "read-only", ...flags, prompt];
}

export function parseCodexEvents(stdout: string): { sessionId: string; text: string } {
  let sessionId = "";
  const texts: string[] = [];
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    const event = JSON.parse(line);
    if (event.type === "thread.started") sessionId = event.thread_id ?? sessionId;
    if (event.type === "error" || event.type === "turn.failed") {
      throw new Error(`codex: ${errorMessage(event)}`);
    }
    if (event.type === "item.completed" && event.item?.type === "agent_message") texts.push(event.item.text ?? "");
  }
  return { sessionId, text: texts.join("\n").trim() };
}

/** API errors arrive as a JSON string inside `message`; unwrap it to the provider's own wording. */
function errorMessage(event: { message?: string; error?: { message?: string } }): string {
  const raw = event.message ?? event.error?.message ?? "unknown error";
  try {
    return JSON.parse(raw).error?.message ?? raw;
  } catch {
    return raw;
  }
}

export class CodexRunner implements AgentRunner {
  readonly id = "codex";
  readonly readsFiles = false;
  #opts: CodexOptions;

  constructor(opts: CodexOptions) {
    this.#opts = opts;
  }

  available(): Promise<Availability> {
    return detect(this.#opts.bin ?? "codex", this.#opts.workdir);
  }

  turn(req: TurnRequest): Promise<TurnResult> {
    return withJsonRetry((r) => this.#once(r), req);
  }

  async #once(req: TurnRequest): Promise<TurnResult> {
    const schemaFile = req.schema ? this.#writeSchema(req.schema) : undefined;
    const res = await run(this.#opts.bin ?? "codex", codexArgs(req, { model: this.#opts.model, schemaFile }), {
      cwd: this.#opts.workdir,
      timeoutMs: this.#opts.timeoutMs,
    });
    const parsed = parseCodexEvents(res.stdout);
    const sessionId = parsed.sessionId || req.sessionId || "";
    if (!sessionId) throw new Error(`codex exited ${res.code}: ${res.stderr.trim().slice(0, 500)}`);
    return { sessionId, text: parsed.text, data: req.schema ? extractJson(parsed.text) : undefined, durationMs: res.durationMs };
  }

  /** --output-schema takes a file path, so each distinct schema is written once under the workdir. */
  #writeSchema(schema: Record<string, unknown>): string {
    const json = JSON.stringify(schema);
    const dir = join(this.#opts.workdir, ".schemas");
    const file = join(dir, `${createHash("sha256").update(json).digest("hex").slice(0, 12)}.json`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, json);
    return file;
  }
}
