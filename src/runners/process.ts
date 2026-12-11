import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { win32 } from "node:path";
import type { Availability } from "./types.ts";

/** How long one model turn may take. */
export const TURN_TIMEOUT_MS = 120_000;

export interface RunOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
}

export interface RunResult {
  /** Null when the process was ended by a signal. */
  code: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

/** The program to start for a command name, and any arguments that go before the caller's. */
export interface Launch {
  file: string;
  args: readonly string[];
}

/** File access for `windowsLaunch`, replaceable in tests. */
export interface LaunchFiles {
  exists: (path: string) => boolean;
  read: (path: string) => string;
}

const DISK: LaunchFiles = { exists: existsSync, read: (path) => readFileSync(path, "utf8") };
const PROGRAMS = new Set([".exe", ".com"]);
const BATCH_FILES = new Set([".cmd", ".bat"]);
/** What an npm, pnpm, or Yarn launcher runs: the quoted path after %dp0% that `%*` follows. */
const LAUNCHER_TARGET = /"%~?dp0%?\\([^"]+)"\s+%\*/;

/**
 * Finds a command on Windows as a shell would, through PATH and PATHEXT. Spawning without a shell
 * only finds `.exe` files, but npm installs a CLI as a `.cmd` launcher, which needs cmd.exe, and
 * cmd.exe cuts a prompt off at its first line break. So a launcher runs the script it points to.
 */
export function windowsLaunch(bin: string, env: NodeJS.ProcessEnv, files: LaunchFiles = DISK): Launch {
  const dirs = envValue(env, "PATH").split(";").map((dir) => dir.replaceAll('"', "")).filter(Boolean);
  const exts = (envValue(env, "PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").map((ext) => ext.toLowerCase());
  for (const dir of dirs) {
    for (const ext of exts.filter((e) => PROGRAMS.has(e) || BATCH_FILES.has(e))) {
      const path = win32.join(dir, `${bin}${ext}`);
      if (!files.exists(path)) continue;
      if (PROGRAMS.has(ext)) return { file: path, args: [] };
      const target = LAUNCHER_TARGET.exec(files.read(path));
      if (!target || !target[1]) throw new Error(`${path} isn't an npm launcher, so the tutor can't start ${bin} from it. Reinstall ${bin} with npm or its own installer.`);
      const script = win32.join(win32.dirname(path), target[1]);
      return PROGRAMS.has(win32.extname(script).toLowerCase()) ? { file: script, args: [] } : { file: process.execPath, args: [script] };
    }
  }
  // Not found: spawning the bare name fails with ENOENT, which reads as "not installed".
  return { file: bin, args: [] };
}

/** Windows environment names ignore case, but a copied `process.env` is a plain object. */
function envValue(env: NodeJS.ProcessEnv, name: string): string {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key ? (env[key] ?? "") : "";
}

/** Runs a command to completion, keeping stdout and stderr apart so warnings never corrupt JSON output. */
export function run(cmd: string, args: string[], opts: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const { timeoutMs } = opts;
    const launch = process.platform === "win32" ? windowsLaunch(cmd, opts.env) : { file: cmd, args: [] };
    const child = spawn(launch.file, [...launch.args, ...args], { cwd: opts.cwd, env: opts.env, stdio: ["ignore", "pipe", "pipe"] });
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
    const res = await run(bin, ["--version"], { cwd, env: process.env, timeoutMs: 15_000 });
    if (res.code !== 0) return { ok: false, reason: res.stderr.trim() || `exit ${res.code}` };
    return { ok: true, version: res.stdout.trim().split("\n")[0] ?? "" };
  } catch (err) {
    // spawn reports EACCES instead of ENOENT when an unreadable directory sits on PATH.
    const code = err instanceof Error && "code" in err ? err.code : null;
    if (code === "ENOENT" || code === "EACCES") return { ok: false, reason: `not installed (${bin} not found on PATH)` };
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}
