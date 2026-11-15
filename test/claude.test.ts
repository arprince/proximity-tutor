import assert from "node:assert/strict";
import { test } from "node:test";
import type { TurnRequest } from "../src/runners/types.ts";
import { must } from "./fixtures.ts";
import { claudeArgs, parseClaudeOutput } from "../src/runners/claude.ts";

const base: TurnRequest = { sessionId: null, system: "Be Socratic.", message: "Help with problem 1", files: [], schema: null };

test("a new session isolates the learner's setup and disables tools", () => {
  const args = claudeArgs(base, { model: "haiku", sessionId: "s-1", resume: false });
  for (const flag of ["--strict-mcp-config", "--disable-slash-commands"]) assert.ok(args.includes(flag), flag);
  assert.equal(args[args.indexOf("--setting-sources") + 1], "local");
  assert.equal(args[args.indexOf("--tools") + 1], "");
  assert.equal(args[args.indexOf("--session-id") + 1], "s-1");
  assert.ok(!args.includes("--resume"));
});

test("a later turn resumes the session", () => {
  const args = claudeArgs({ ...base, sessionId: "s-1" }, { model: "haiku", sessionId: "s-1", resume: true });
  assert.equal(args[args.indexOf("--resume") + 1], "s-1");
  assert.ok(!args.includes("--session-id"));
});

test("uploads enable only the Read tool and are named in the prompt", () => {
  const args = claudeArgs({ ...base, files: ["/w/uploads/hw.pdf"] }, { model: "haiku", sessionId: "s", resume: false });
  assert.equal(args[args.indexOf("--tools") + 1], "Read");
  assert.match(must(args[args.indexOf("-p") + 1]), /\/w\/uploads\/hw\.pdf/);
});

test("a schema is passed as JSON", () => {
  const args = claudeArgs({ ...base, schema: { type: "object" } }, { model: "haiku", sessionId: "s", resume: false });
  assert.equal(args[args.indexOf("--json-schema") + 1], '{"type":"object"}');
});

test("parses the result, structured output, and session id", () => {
  const out = parseClaudeOutput(JSON.stringify({
    type: "result", subtype: "success", is_error: false, session_id: "s-1",
    result: "{}", structured_output: { step_verdict: "incorrect" }, total_cost_usd: 0.0004,
  }));
  assert.deepEqual(out, { sessionId: "s-1", text: "{}", data: { step_verdict: "incorrect" }, costUsd: 0.0004 });
  assert.throws(() => parseClaudeOutput(JSON.stringify({ type: "result", subtype: "success", result: "{}" })), /no session id/, "a reply without its session can't be continued");
});

test("an error result throws", () => {
  assert.throws(() => parseClaudeOutput(JSON.stringify({ type: "result", subtype: "error_during_execution", is_error: true })), /claude/);
});
