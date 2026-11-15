import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { isRecord, parseJson, stringOr } from "../narrow.ts";
import { extractJson } from "./json.ts";
import { composeMessage } from "./opencode.ts";
import { detect, run, TURN_TIMEOUT_MS } from "./process.ts";
import { withJsonRetry } from "./retry.ts";
import type { AgentRunner, Availability, JsonSchema, TurnRequest, TurnResult } from "./types.ts";

// Flags verified against codex-cli 0.164.0 help output. The JSONL event shapes parsed
// below still need a live check once Codex is logged in.

export interface CodexOptions {
  workdir: string;
  /** Null uses the model Codex is configured with. */
  model: string | null;
}

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);

export function codexArgs(req: TurnRequest, opts: { model: string | null; schemaFile: string | null }): string[] {
  const flags = ["--json", "--skip-git-repo-check", "--ignore-user-config"];
  if (opts.model) flags.push("-m", opts.model);
  if (opts.schemaFile) flags.push("--output-schema", opts.schemaFile);
  for (const file of req.files) {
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
    const event = parseJson(line);
    if (!isRecord(event)) continue;
    if (event.type === "thread.started") sessionId = stringOr(event.thread_id, sessionId);
    if (event.type === "error" || event.type === "turn.failed") {
      throw new Error(`codex: ${errorMessage(event)}`);
    }
    if (event.type === "item.completed" && isRecord(event.item) && event.item.type === "agent_message") texts.push(stringOr(event.item.text, ""));
  }
  return { sessionId, text: texts.join("\n").trim() };
}

/** API errors arrive as a JSON string inside `message`; unwrap it to the provider's own wording. */
function errorMessage(event: Record<string, unknown>): string {
  const raw = stringOr(event.message, stringOr(isRecord(event.error) ? event.error.message : null, "unknown error"));
  try {
    const inner = parseJson(raw);
    return isRecord(inner) && isRecord(inner.error) ? stringOr(inner.error.message, raw) : raw;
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
    return detect("codex", this.#opts.workdir);
  }

  turn(req: TurnRequest): Promise<TurnResult> {
    return withJsonRetry((r) => this.#once(r), req);
  }

  async #once(req: TurnRequest): Promise<TurnResult> {
    const schemaFile = req.schema ? this.#writeSchema(req.schema) : null;
    const res = await run("codex", codexArgs(req, { model: this.#opts.model, schemaFile }), {
      cwd: this.#opts.workdir,
      env: process.env,
      timeoutMs: TURN_TIMEOUT_MS,
    });
    const parsed = parseCodexEvents(res.stdout);
    const sessionId = parsed.sessionId || req.sessionId;
    if (!sessionId) throw new Error(`codex exited ${res.code}: ${res.stderr.trim().slice(0, 500)}`);
    return { sessionId, text: parsed.text, data: req.schema ? extractJson(parsed.text) : undefined, durationMs: res.durationMs, costUsd: null, retried: false };
  }

  /** --output-schema takes a file path, so each distinct schema is written once under the workdir. */
  #writeSchema(schema: JsonSchema): string {
    const json = JSON.stringify(schema);
    const dir = join(this.#opts.workdir, ".schemas");
    const file = join(dir, `${createHash("sha256").update(json).digest("hex").slice(0, 12)}.json`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, json);
    return file;
  }
}
