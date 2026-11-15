import { randomUUID } from "node:crypto";
import { isRecord, parseJson, stringOr } from "../narrow.ts";
import { detect, run, TURN_TIMEOUT_MS } from "./process.ts";
import type { AgentRunner, Availability, TurnRequest, TurnResult } from "./types.ts";

export interface ClaudeOptions {
  model: string;
  workdir: string;
}

/**
 * Builds `claude -p` arguments that load none of the learner's own setup: no MCP servers,
 * skills, or user CLAUDE.md, and no tools except Read when there is an upload to read.
 */
export function claudeArgs(req: TurnRequest, opts: { model: string; sessionId: string; resume: boolean }): string[] {
  const args = [
    "-p", withFiles(req),
    "--output-format", "json",
    "--system-prompt", req.system,
    "--model", opts.model,
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--setting-sources", "local",
    "--tools", req.files.length ? "Read" : "",
    opts.resume ? "--resume" : "--session-id", opts.sessionId,
  ];
  if (req.schema) args.push("--json-schema", JSON.stringify(req.schema));
  return args;
}

function withFiles(req: TurnRequest): string {
  if (!req.files.length) return req.message;
  const list = req.files.map((f) => `- ${f}`).join("\n");
  return `${req.message}\n\nUploaded files (read them before replying):\n${list}`;
}

export function parseClaudeOutput(stdout: string): Omit<TurnResult, "durationMs" | "retried"> {
  const out = parseJson(stdout);
  if (!isRecord(out)) throw new Error("claude: the reply wasn't a JSON object");
  if (out.is_error === true || out.subtype !== "success") {
    throw new Error(`claude: ${stringOr(out.result, stringOr(out.subtype, "unknown error"))}`);
  }
  if (typeof out.session_id !== "string") throw new Error("claude: the reply had no session id");
  return {
    sessionId: out.session_id,
    text: stringOr(out.result, ""),
    data: out.structured_output,
    costUsd: typeof out.total_cost_usd === "number" ? out.total_cost_usd : null,
  };
}

export class ClaudeCodeRunner implements AgentRunner {
  readonly id = "claude";
  readonly readsFiles = true;
  #opts: ClaudeOptions;

  constructor(opts: ClaudeOptions) {
    this.#opts = opts;
  }

  available(): Promise<Availability> {
    return detect("claude", this.#opts.workdir);
  }

  async turn(req: TurnRequest): Promise<TurnResult> {
    const resume = req.sessionId !== null;
    const sessionId = req.sessionId ?? randomUUID();
    const env = { ...process.env };
    // A nested `claude` refuses to start while this marker from a parent session is set.
    delete env.CLAUDECODE;
    const res = await run("claude", claudeArgs(req, { model: this.#opts.model, sessionId, resume }), {
      cwd: this.#opts.workdir,
      env,
      timeoutMs: TURN_TIMEOUT_MS,
    });
    if (!res.stdout.trim()) throw new Error(`claude exited ${res.code}: ${res.stderr.trim().slice(0, 500)}`);
    return { ...parseClaudeOutput(res.stdout), durationMs: res.durationMs, retried: false };
  }
}
