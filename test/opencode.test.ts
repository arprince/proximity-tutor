import assert from "node:assert/strict";
import { test } from "node:test";
import type { TurnRequest } from "../src/runners/types.ts";
import { must } from "./fixtures.ts";
import { chooseModel, composeMessage, opencodeArgs, parseOpenCodeEvents } from "../src/runners/opencode.ts";

test("picks the first preferred free model on offer, else any free model", () => {
  const offered = ["opencode/big-pickle", "opencode/deepseek-v4.1-flash-free", "opencode/glm-5.3-flash-free"];
  assert.equal(chooseModel(offered, ["opencode/beam-free", "opencode/deepseek-v4.1-flash-free"]), "opencode/deepseek-v4.1-flash-free");
  assert.equal(chooseModel(offered, ["opencode/beam-free"]), "opencode/deepseek-v4.1-flash-free");
  assert.equal(chooseModel(["opencode/big-pickle"], ["opencode/beam-free"]), null);
});

const base: TurnRequest = { sessionId: null, system: "Be Socratic.", message: "Help with problem 1", files: [], schema: null };

test("uses the given agent and model and resumes by session id", () => {
  const args = opencodeArgs({ ...base, sessionId: "ses_1" }, { model: "opencode/free", agent: "plan" });
  assert.deepEqual(args.slice(0, 7), ["run", "--format", "json", "--agent", "plan", "-m", "opencode/free"]);
  assert.equal(args[args.indexOf("-s") + 1], "ses_1");
});

test("the message comes before -f so it is not read as a file name", () => {
  const args = opencodeArgs({ ...base, files: ["/w/a.pdf", "/w/b.png"] }, { model: "m", agent: "plan" });
  const f = args.indexOf("-f");
  assert.match(must(args[f - 1]), /\[Student\]/);
  assert.deepEqual(args.slice(f + 1), ["/w/a.pdf", "/w/b.png"]);
});

test("instructions and the reply schema travel inside the message", () => {
  const msg = composeMessage({ ...base, schema: { type: "object" } });
  assert.match(msg, /\[Tutor instructions\]\nBe Socratic\./);
  assert.match(msg, /\{"type":"object"\}/);
  assert.match(msg, /\[Student\]\nHelp with problem 1$/);
});

test("collects text parts and the session id from JSON events", () => {
  const stdout = [
    '{"type":"step_start","sessionID":"ses_1","part":{"type":"step-start"}}',
    '{"type":"text","sessionID":"ses_1","part":{"type":"text","text":"What rule applies?"}}',
    '{"type":"step_finish","sessionID":"ses_1","part":{"type":"step-finish"}}',
  ].join("\n");
  assert.deepEqual(parseOpenCodeEvents(stdout), { sessionId: "ses_1", text: "What rule applies?" });
});

test("an error event throws with the provider's message", () => {
  const stdout = '{"type":"error","sessionID":"ses_1","error":{"name":"APIError","data":{"message":"free tier only inside OpenCode"}}}';
  assert.throws(() => parseOpenCodeEvents(stdout), /free tier only inside OpenCode/);
});
