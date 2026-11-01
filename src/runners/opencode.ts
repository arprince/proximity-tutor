import { extractJson } from "./json.ts";
import { detect, run } from "./process.ts";
import { withJsonRetry } from "./retry.ts";
import type { AgentRunner, Availability, TurnRequest, TurnResult } from "./types.ts";

export interface OpenCodeOptions {
  model: string;
  workdir: string;
  /** Free-tier models reject custom agents, so the default is the built-in read-only `plan` agent. */
  agent?: string;
  /** Whether the chosen model accepts PDF and image attachments. */
  readsFiles?: boolean;
  bin?: string;
  timeoutMs?: number;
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
  if (req.files?.length) args.push("-f", ...req.files);
  return args;
}

/** The first preferred model currently offered, else any offered free model. */
export function chooseModel(offered: string[], preferred: string[]): string | undefined {
  return preferred.find((m) => offered.includes(m)) ?? offered.find((m) => m.endsWith("-free"));
}

/** Lists the models OpenCode's own provider offers right now; the free lineup changes often. */
export async function offeredModels(workdir: string, bin = "opencode"): Promise<string[]> {
  const res = await run(bin, ["models", "opencode"], { cwd: workdir, timeoutMs: 60_000 });
  return res.stdout.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("opencode/"));
}

export function parseOpenCodeEvents(stdout: string): { sessionId: string; text: string } {
  let sessionId = "";
  const texts: string[] = [];
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    const event = JSON.parse(line);
    sessionId = event.sessionID ?? sessionId;
    if (event.type === "error") {
      throw new Error(`opencode: ${event.error?.data?.message ?? event.error?.name ?? "unknown error"}`);
    }
    if (event.type === "text" && event.part?.text) texts.push(event.part.text);
  }
  return { sessionId, text: texts.join("\n").trim() };
}

export class OpenCodeRunner implements AgentRunner {
  readonly id = "opencode";
  readonly readsFiles: boolean;
  #opts: OpenCodeOptions;

  constructor(opts: OpenCodeOptions) {
    this.#opts = opts;
    this.readsFiles = opts.readsFiles ?? false;
  }

  available(): Promise<Availability> {
    return detect(this.#opts.bin ?? "opencode", this.#opts.workdir);
  }

  turn(req: TurnRequest): Promise<TurnResult> {
    return withJsonRetry((r) => this.#once(r), req);
  }

  async #once(req: TurnRequest): Promise<TurnResult> {
    const args = opencodeArgs(req, { model: this.#opts.model, agent: this.#opts.agent ?? "plan" });
    const res = await run(this.#opts.bin ?? "opencode", args, { cwd: this.#opts.workdir, timeoutMs: this.#opts.timeoutMs });
    const parsed = parseOpenCodeEvents(res.stdout);
    if (!parsed.sessionId) throw new Error(`opencode exited ${res.code}: ${res.stderr.trim().slice(0, 500)}`);
    return { ...parsed, data: req.schema ? extractJson(parsed.text) : undefined, durationMs: res.durationMs };
  }
}
