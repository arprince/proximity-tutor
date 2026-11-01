import { spawn } from "node:child_process";
import type { Availability } from "./types.ts";

export interface RunOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

/** Runs a command to completion, keeping stdout and stderr apart so warnings never corrupt JSON output. */
export function run(cmd: string, args: string[], opts: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timeoutMs = opts.timeoutMs ?? 120_000;
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`${cmd} timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, durationMs: Date.now() - started });
    });
  });
}

/** Reports whether a CLI is installed, using its `--version` output. */
export async function detect(bin: string, cwd: string): Promise<Availability> {
  try {
    const res = await run(bin, ["--version"], { cwd, timeoutMs: 15_000 });
    if (res.code !== 0) return { ok: false, reason: res.stderr.trim() || `exit ${res.code}` };
    return { ok: true, version: res.stdout.trim().split("\n")[0] };
  } catch (err) {
    // spawn reports EACCES instead of ENOENT when an unreadable directory sits on PATH.
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "EACCES") return { ok: false, reason: `not installed (${bin} not found on PATH)` };
    return { ok: false, reason: (err as Error).message };
  }
}
