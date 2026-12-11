import { isRecord, parseJson, stringOr } from "../narrow.ts";
import { extractJson } from "./json.ts";
import { detect, run, TURN_TIMEOUT_MS } from "./process.ts";
import { withJsonRetry } from "./retry.ts";
import type { AgentRunner, Availability, TurnRequest, TurnResult } from "./types.ts";

export interface OpenCodeOptions {
  model: string;
  workdir: string;
  /** Free-tier models reject custom agents, so this is the built-in read-only `plan` agent. */
  agent: string;
  /** Whether the chosen model accepts PDF and image attachments. */
  readsFiles: boolean;
}

/** The tutor instructions travel inside each message, since the agent's own system prompt can't be replaced. */
export function composeMessage(req: TurnRequest): string {
  const parts = [`[Tutor instructions]\n${req.system}`];
  if (req.schema) {
    parts.push(`[Reply format]\nReply with only a JSON object matching this JSON Schema, and no other text:\n${JSON.stringify(req.schema)}`);
  }
  parts.push(`[Student]\n${req.message}`);
  return parts.join("\n\n");
}

export function opencodeArgs(req: TurnRequest, opts: { model: string; agent: string }): string[] {
  const args = ["run", "--format", "json", "--agent", opts.agent, "-m", opts.model];
  if (req.sessionId) args.push("-s", req.sessionId);
  // The message must come before -f, which otherwise swallows it as another file name.
  args.push(composeMessage(req));
  if (req.files.length) args.push("-f", ...req.files);
  return args;
}

/** The first preferred model currently offered, else any offered free model. */
export function chooseModel(offered: string[], preferred: readonly string[]): string | null {
  return preferred.find((m) => offered.includes(m)) ?? offered.find((m) => m.endsWith("-free")) ?? null;
}

/**
 * Lists the models OpenCode's own provider offers right now; the free lineup changes often.
 * `--refresh` asks models.dev, because a first run otherwise lists the copy bundled with opencode,
 * and a model picked from that may be gone ("Unexpected server error" on every turn).
 */
export async function offeredModels(workdir: string): Promise<string[]> {
  const res = await run("opencode", ["models", "opencode", "--refresh"], { cwd: workdir, env: process.env, timeoutMs: 60_000 });
  return res.stdout.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("opencode/"));
}

export function parseOpenCodeEvents(stdout: string): { sessionId: string; text: string } {
  let sessionId = "";
  const texts: string[] = [];
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    const event = parseJson(line);
    if (!isRecord(event)) continue;
    sessionId = stringOr(event.sessionID, sessionId);
    if (event.type === "error") throw new Error(`opencode: ${errorText(event.error)}`);
    if (event.type === "text" && isRecord(event.part) && typeof event.part.text === "string" && event.part.text) texts.push(event.part.text);
  }
  return { sessionId, text: texts.join("\n").trim() };
}

function errorText(error: unknown): string {
  if (!isRecord(error)) return "unknown error";
  return stringOr(isRecord(error.data) ? error.data.message : null, stringOr(error.name, "unknown error"));
}

export class OpenCodeRunner implements AgentRunner {
  readonly id = "opencode";
  readonly readsFiles: boolean;
  #opts: OpenCodeOptions;

  constructor(opts: OpenCodeOptions) {
    this.#opts = opts;
    this.readsFiles = opts.readsFiles;
  }

  available(): Promise<Availability> {
    return detect("opencode", this.#opts.workdir);
  }

  turn(req: TurnRequest): Promise<TurnResult> {
    return withJsonRetry((r) => this.#once(r), req);
  }

  async #once(req: TurnRequest): Promise<TurnResult> {
    const args = opencodeArgs(req, { model: this.#opts.model, agent: this.#opts.agent });
    const res = await run("opencode", args, { cwd: this.#opts.workdir, env: process.env, timeoutMs: TURN_TIMEOUT_MS });
    const parsed = parseOpenCodeEvents(res.stdout);
    if (!parsed.sessionId) throw new Error(`opencode exited ${res.code}: ${res.stderr.trim().slice(0, 500)}`);
    return { ...parsed, data: req.schema ? extractJson(parsed.text) : undefined, durationMs: res.durationMs, costUsd: null, retried: false };
  }
}
