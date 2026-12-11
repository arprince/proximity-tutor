import assert from "node:assert/strict";
import { test } from "node:test";
import { codexArgs, parseCodexEvents } from "../src/runners/codex.ts";
import { windowsLaunch } from "../src/runners/process.ts";
import type { LaunchFiles } from "../src/runners/process.ts";
import { must } from "./fixtures.ts";
import { JSON_REPAIR, withJsonRetry } from "../src/runners/retry.ts";
import type { TurnRequest, TurnResult } from "../src/runners/types.ts";

const base: TurnRequest = { sessionId: null, system: "Be Socratic.", message: "Help with problem 1", files: [], schema: null };
/** A reply with no JSON in it. */
const noJson: TurnResult = { sessionId: "s", text: "", data: undefined, durationMs: 1, costUsd: null, retried: false };

test("a reply that isn't JSON gets one retry in the same session", async () => {
  const sent: TurnRequest[] = [];
  const replies: TurnResult[] = [
    { ...noJson, sessionId: "s-1", text: "Sure, here you go", durationMs: 100 },
    { ...noJson, sessionId: "s-1", text: '{"step_verdict":"correct"}', data: { step_verdict: "correct" }, durationMs: 50 },
  ];
  const result = await withJsonRetry(async (req) => { sent.push(req); return must(replies[sent.length - 1]); }, { ...base, schema: { type: "object" } });
  assert.equal(sent.length, 2);
  assert.equal(must(sent[1]).sessionId, "s-1");
  assert.equal(must(sent[1]).message, JSON_REPAIR);
  assert.deepEqual(result.data, { step_verdict: "correct" });
  assert.equal(result.durationMs, 150);
  assert.equal(result.retried, true);
});

test("no retry when the reply parsed or no schema was asked for", async () => {
  let calls = 0;
  const send = async (): Promise<TurnResult> => { calls++; return { ...noJson, text: "hi" }; };
  await withJsonRetry(send, base);
  assert.equal(calls, 1);
  calls = 0;
  await withJsonRetry(async () => { calls++; return { ...noJson, text: "{}", data: {} }; }, { ...base, schema: {} });
  assert.equal(calls, 1);
});

test("a new Codex session is read-only and ignores the user's Codex config", () => {
  const args = codexArgs({ ...base, files: ["/w/photo.png", "/w/hw.pdf"] }, { model: "gpt-x", schemaFile: "/w/s.json" });
  assert.deepEqual(args.slice(0, 3), ["exec", "--sandbox", "read-only"]);
  for (const flag of ["--json", "--skip-git-repo-check", "--ignore-user-config"]) assert.ok(args.includes(flag), flag);
  assert.equal(args[args.indexOf("--output-schema") + 1], "/w/s.json");
  assert.ok(args.includes("--image=/w/photo.png"));
  assert.ok(!args.some((a) => a.includes("hw.pdf")), "PDFs are not passed as images");
  assert.match(must(args.at(-1)), /\[Student\]/);
});

test("a later Codex turn resumes by session id without a sandbox flag", () => {
  const args = codexArgs({ ...base, sessionId: "thread-1" }, { model: null, schemaFile: null });
  assert.deepEqual(args.slice(0, 2), ["exec", "resume"]);
  assert.ok(!args.includes("--sandbox"));
  assert.equal(args.at(-2), "thread-1");
});

// Event lines captured from codex-cli 0.164.0.
test("parses the Codex thread id and agent message", () => {
  const stdout = [
    '{"type":"thread.started","thread_id":"01a16ebf-39f4-7933-833c-832e68bf5fa2"}',
    '{"type":"turn.started"}',
    '{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"hello from codex"}}',
    '{"type":"turn.completed","usage":{"input_tokens":12975,"output_tokens":8}}',
  ].join("\n");
  assert.deepEqual(parseCodexEvents(stdout), { sessionId: "01a16ebf-39f4-7933-833c-832e68bf5fa2", text: "hello from codex" });
});

test("a Codex API error surfaces the provider's message", () => {
  const inner = JSON.stringify({ type: "error", error: { message: "Invalid schema for response_format" }, status: 400 });
  assert.throws(() => parseCodexEvents(JSON.stringify({ type: "error", message: inner })), /^Error: codex: Invalid schema for response_format$/);
});

test("the reply schema meets OpenAI strict mode: every property is required", async () => {
  const { REPLY_SCHEMA } = await import("../src/tutor/prompt.ts");
  assert.deepEqual([...REPLY_SCHEMA.required].sort(), Object.keys(REPLY_SCHEMA.properties).sort());
  assert.equal(REPLY_SCHEMA.additionalProperties, false);
});

/** What npm writes for `npm install -g @openai/codex` on Windows. */
const NPM_LAUNCHER = String.raw`@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0

IF EXIST "%dp0%\node.exe" (
  SET "_prog=%dp0%\node.exe"
) ELSE (
  SET "_prog=node"
  SET PATHEXT=%PATHEXT:;.JS;=;%
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\node_modules\@openai\codex\bin\codex.js" %*
`;

/** What pnpm writes for a global install. */
const PNPM_LAUNCHER = String.raw`@SETLOCAL
@IF EXIST "%~dp0\node.exe" (
  "%~dp0\node.exe"  "%~dp0\global\5\node_modules\opencode-ai\bin\opencode" %*
) ELSE (
  @SET PATHEXT=%PATHEXT:;.JS;=;%
  node  "%~dp0\global\5\node_modules\opencode-ai\bin\opencode" %*
)
`;

function windowsDisk(files: Record<string, string>): LaunchFiles {
  return { exists: (path) => path in files, read: (path) => must(files[path], path) };
}

const NPM = String.raw`C:\Users\ana\AppData\Roaming\npm`;
const LOCAL = String.raw`C:\Users\ana\.local\bin`;
const winEnv = { Path: `${LOCAL};"${NPM}"`, PATHEXT: ".COM;.EXE;.BAT;.CMD;.VBS;.JS" };

test("on Windows, a CLI npm installed runs as the Node script its .cmd launcher points to", () => {
  const disk = windowsDisk({ [`${NPM}\\codex.cmd`]: NPM_LAUNCHER, [`${NPM}\\codex`]: "#!/bin/sh" });
  assert.deepEqual(windowsLaunch("codex", winEnv, disk), { file: process.execPath, args: [`${NPM}\\node_modules\\@openai\\codex\\bin\\codex.js`] });
});

test("on Windows, a pnpm launcher works the same way", () => {
  const disk = windowsDisk({ [`${NPM}\\opencode.cmd`]: PNPM_LAUNCHER });
  const env = { PATH: NPM, PATHEXT: ".EXE;.CMD" };
  assert.deepEqual(windowsLaunch("opencode", env, disk), { file: process.execPath, args: [`${NPM}\\global\\5\\node_modules\\opencode-ai\\bin\\opencode`] });
});

test("on Windows, a program is started directly, from the first folder on PATH that has it", () => {
  const disk = windowsDisk({ [`${LOCAL}\\claude.exe`]: "", [`${NPM}\\claude.cmd`]: NPM_LAUNCHER });
  assert.deepEqual(windowsLaunch("claude", winEnv, disk), { file: `${LOCAL}\\claude.exe`, args: [] });
});

test("on Windows, a missing CLI is left to fail as not installed, and a .cmd that isn't a launcher says why", () => {
  assert.deepEqual(windowsLaunch("codex", winEnv, windowsDisk({})), { file: "codex", args: [] });
  const disk = windowsDisk({ [`${NPM}\\codex.cmd`]: "@echo off\r\ncodex-real.exe %*\r\n" });
  assert.throws(() => windowsLaunch("codex", winEnv, disk), /isn't an npm launcher/);
});
