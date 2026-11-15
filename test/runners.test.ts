import assert from "node:assert/strict";
import { test } from "node:test";
import { codexArgs, parseCodexEvents } from "../src/runners/codex.ts";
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
