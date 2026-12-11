import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { updateMastery } from "../src/tutor/bkt.ts";
import { TutorError } from "../src/tutor/errors.ts";
import * as moves from "../src/tutor/moves.ts";
import { REPLY_SCHEMA } from "../src/tutor/prompt.ts";
import { LEAK_FALLBACK } from "../src/tutor/turn.ts";
import { XP } from "../src/tutor/xp.ts";
import type { TranscriptEntry } from "../src/tutor/views.ts";
import { check, graded, LIMIT, PLAN, POWER, must, setup, solve, solveAfterMistake, verdict } from "./fixtures.ts";

const textOf = (entry: TranscriptEntry | undefined): string => (entry && "text" in entry ? entry.text : "");

test("a hint opens a set time after the problem opens, and each answer restarts the wait", async () => {
  const { tutor, runner, problemId } = await setup(undefined, { learning: 40, practiced: 40 });
  const p = { id: problemId };
  let view = await tutor.open(p.id);
  assert.equal(view.hint.status, "waiting");
  await assert.rejects(tutor.hint(p.id), /a minute after your last answer/);
  await sleep(60);
  assert.equal(tutor.view(p.id).hint.status, "open");

  runner.tutorReplies.push(verdict("incorrect"));
  view = await tutor.attempt(p.id, "3x^2", null);
  assert.equal(view.hint.status, "waiting", "the answer restarted the wait");
  await sleep(60);
  view = await tutor.hint(p.id);
  assert.equal(view.hintLevel, 1);
  assert.equal(view.hint.status, "open", "taking a hint doesn't restart it; only answers do");
});

test("hints fade: open right away while a skill is new, and wait once its bar is past halfway", async () => {
  const { tutor, store, problemId } = await setup(undefined, { learning: 0, practiced: 60_000 });
  const view = await tutor.open(problemId);
  assert.deepEqual(view.hint, { status: "open", faded: false });

  const skill = view.skill;
  // Halfway exactly still counts as new; just past it, the wait starts from opening the problem.
  store.setMastery(skill, 0.2 + 0.5 * (0.95 - 0.2));
  assert.deepEqual(tutor.view(problemId).hint, { status: "open", faded: false });
  store.setMastery(skill, 0.7);
  const waiting = tutor.view(problemId).hint;
  assert.equal(waiting.status, "waiting");
  if (waiting.status === "waiting") assert.ok(Date.parse(waiting.opensAt) - Date.now() > 50_000, "about a minute from opening");
  await assert.rejects(tutor.hint(problemId), /a minute after your last answer/);
});

test("one first-try answer carries a new skill past halfway, so the next problem of that type makes its hint wait", async () => {
  const { tutor, runner, problems } = await setup(undefined, { learning: 0, practiced: 60_000 });
  const [other, first, next] = [must(problems[0]), must(problems[1]), must(problems[2])];
  assert.equal(first.skill, next.skill);
  assert.deepEqual((await tutor.open(next.id)).hint, { status: "open", faded: false }, "a new skill's hint is ready at once");

  await solve(tutor, runner, first.id);
  assert.equal(tutor.view(next.id).hint.status, "waiting", "the same type now waits, counted from opening");
  assert.deepEqual((await tutor.open(other.id)).hint, { status: "open", faded: false }, "another type is still new");
});

test("a problem looked at early doesn't use up its minute: work on another problem restarts the wait", async () => {
  const { tutor, runner, store, problems } = await setup(undefined, { learning: 0, practiced: 60_000 });
  const [first, next] = [must(problems[1]), must(problems[2])];
  await tutor.open(next.id);
  // A peek two minutes ago, while the skill was still new: that minute has long run out.
  store.updateProblem(next.id, { openedAt: new Date(Date.now() - 120_000).toISOString() });

  const answered = Date.now();
  await solve(tutor, runner, first.id);
  const hint = tutor.view(next.id).hint;
  assert.equal(hint.status, "waiting", "the minute starts again from the answer on the other problem");
  if (hint.status === "waiting") assert.ok(Date.parse(hint.opensAt) - answered >= 59_000);
});

test("the explanation is optional: skipping it finishes the problem without its XP", async () => {
  const { tutor, runner, store, problems, assignmentId } = await setup();
  const p1 = must(problems[0]);
  const p2 = must(problems[1]);
  const p3 = must(problems[2]);
  await solveAfterMistake(tutor, runner, p2.id);
  const before = store.totalXp();
  const view = tutor.skipExplanation(p2.id);
  assert.equal(view.phase, "done");
  assert.equal(store.totalXp(), before, "no explanation XP");
  assert.equal(textOf(view.transcript.at(-1)), "Skipped the explanation");
  assert.throws(() => tutor.skipExplanation(p1.id), TutorError, "only during the explanation step");
  await solve(tutor, runner, p3.id);
  assert.equal(must(tutor.checks(assignmentId).find((c) => c.skill === POWER)).status, "open", "a skipped explanation still finishes the problem");
});

test("a hint request carries the errors already noted in the student's work", async () => {
  const { tutor, runner, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push({ tutor_message: "Not quite.", step_verdict: "incorrect", misconception: "Squared each term of x + h separately." });
  await tutor.attempt(problemId, "3x^2 + 3h^2", null);
  await tutor.hint(problemId);
  const request = must(runner.calls.at(-1));
  assert.equal(request.schema, moves.HINT_SCHEMA);
  assert.match(request.message, /Errors already noted in their work: Squared each term of x \+ h separately\./);
});

test("opening a problem prepares its private plan once", async () => {
  const { tutor, runner, problemId, store } = await setup();
  await tutor.open(problemId);
  await tutor.open(problemId);
  assert.equal(runner.calls.filter((c) => c.schema === moves.PLAN_SCHEMA).length, 1);
  assert.deepEqual(must(store.problem(problemId)).plan, PLAN);
});

test("a full pass: attempt first, free hints, solve, then one explanation finishes the problem", async () => {
  const { tutor, runner, store, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect", "Powers don't distribute over sums. What is (x+h)(x+h)?"));
  let view = await tutor.attempt(problemId, "3x^2 + 3h^2", 2);
  assert.equal(store.totalXp(), 0, "a wrong answer earns no XP");
  assert.deepEqual(view.hint, { status: "open", faded: false });
  assert.deepEqual(view.transcript.at(-1), { role: "tutor", text: "Powers don't distribute over sums. What is (x+h)(x+h)?", tag: "notQuite" });

  runner.tutorReplies.push({ gap: "How to expand a squared binomial.", tutor_message: "Expand (x+h)^2 first." });
  view = await tutor.hint(problemId);
  assert.equal(view.hintLevel, 1);
  assert.equal(store.totalXp(), 0, "hints cost nothing");
  assert.deepEqual(view.transcript.at(-1), { role: "tutor", text: "Expand (x+h)^2 first.", tag: "hint", level: 1 });
  assert.ok(!view.transcript.some((e) => /Asked for hint/.test(textOf(e))), "the Hint label replaces the request line");
  const hint = must(store.events(problemId).find((e) => e.kind === "hint"));
  assert.deepEqual(hint.kind === "hint" && [hint.level, hint.gap], [1, "How to expand a squared binomial."], "the diagnosed gap is kept");

  runner.tutorReplies.push(verdict("correct", "Right. Why does the h term vanish?"));
  view = await tutor.attempt(problemId, "6x + 2", null);
  assert.equal(view.phase, "explain", "a mistake on the way asks for an explanation");
  assert.equal(view.outcome, "helped");
  assert.equal(must(view.transcript.at(-1)).role, "correct", "a correct answer shows only Correct");
  assert.ok(!view.transcript.some((e) => textOf(e).includes("Why does the h term vanish")), "with no extra commentary");

  runner.tutorReplies.push(graded(4, "You connected the cancellation to the limit."));
  view = await tutor.explain(problemId, "After dividing by h, the leftover 3h goes to 0 as h goes to 0.");
  assert.equal(view.phase, "done", "transfer comes later, as the type's Transfer Check");
  assert.equal(store.totalXp(), XP.solvedWithHints + XP.explanation.engaged + XP.explanation.idea + XP.explanation.steps + XP.explanation.connected);
  assert.deepEqual(view.transcript.at(-2), { role: "grade", criteria: [
    { criterion: "engaged", met: true, xp: XP.explanation.engaged },
    { criterion: "idea", met: true, xp: XP.explanation.idea },
    { criterion: "steps", met: true, xp: XP.explanation.steps },
    { criterion: "connected", met: true, xp: XP.explanation.connected },
    { criterion: "beyond", met: false, xp: XP.explanation.beyond },
  ] }, "the learner sees which parts of the explanation earned what, before the tutor's note");
});

test("a first-try solve needs no explanation and earns what an explained mistake can", async () => {
  const { tutor, runner, store, problemId } = await setup();
  const view = await solve(tutor, runner, problemId);
  assert.deepEqual([view.phase, view.outcome], ["done", "solo"]);
  assert.equal(store.totalXp(), XP.solvedIndependently + XP.firstTry);
  assert.ok(!runner.calls.some((c) => c.schema === moves.EXPLAIN_SCHEMA), "no explanation was asked for");
});

test("an off-topic explanation earns nothing and gets one more try", async () => {
  const { tutor, runner, store, problemId } = await setup();
  await solveAfterMistake(tutor, runner, problemId);
  const before = store.totalXp();
  runner.tutorReplies.push(graded(1, "Say why dividing by h first is allowed.", { engaged: false }));
  let view = await tutor.explain(problemId, "idk lol");
  assert.equal(store.totalXp(), before, "taking part means trying to explain this problem");
  assert.deepEqual([view.phase, view.explainRetry], ["explain", true]);
  assert.match(must(runner.calls.at(-1)).message, /they get one more try/);
  runner.tutorReplies.push(graded(2, "Name why the h terms cancel.", { error: "h/h is 0" }));
  view = await tutor.explain(problemId, "You divide by h and h/h is 0.");
  assert.equal(view.phase, "done", "the second try finishes it, whatever it says");
  assert.equal(store.totalXp(), before + XP.explanation.engaged + XP.explanation.idea, "one correct idea, with a named error that doesn't cost XP by itself");
  assert.doesNotMatch(must(runner.calls.at(-1)).message, /they get one more try/);
});

test("mastery moves fully on unassisted work and partly on a solve reached with help", async () => {
  const { tutor, runner, store, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect"));
  await tutor.attempt(problemId, "wrong", null);
  const afterMiss = store.mastery(LIMIT);
  assert.ok(afterMiss < 0.2, "an unassisted error lowers the estimate");

  await tutor.hint(problemId);
  runner.tutorReplies.push(verdict("correct"));
  await tutor.attempt(problemId, "6x + 2", null);
  const afterHelp = store.mastery(LIMIT);
  assert.ok(afterHelp > afterMiss, "a solve with a hint still raises it");
  assert.ok(afterHelp < updateMastery(afterMiss, true), "but by less than an unassisted solve would");

  runner.tutorReplies.push(graded(4, "ok"));
  await tutor.explain(problemId, "because");
  const { assignmentId } = must(store.problem(problemId));
  await solve(tutor, runner, must(must(store.assignment(assignmentId)).problems[3]).id);
  const beforeCheck = store.mastery(LIMIT);
  await check(tutor, runner, assignmentId, LIMIT);
  assert.ok(store.mastery(LIMIT) > beforeCheck, "a passed Transfer Check raises it in full");
  assert.ok(must(tutor.skills(assignmentId)[0]).percent > 0);
});

test("the leak guard rewrites a reply that gives away an unreached result", async () => {
  const { tutor, runner, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(
    verdict("partial", "Almost: the answer is \\(6x+2\\)."),
    verdict("partial", "Almost. What happens to the 3h term as h goes to 0?"),
  );
  const view = await tutor.attempt(problemId, "6x + 3h + 2", null);
  const repair = must(runner.calls.at(-1));
  assert.match(repair.message, /revealed "6x \+ 2"/);
  assert.equal(repair.schema, REPLY_SCHEMA);
  assert.equal(textOf(view.transcript.at(-1)), "Almost. What happens to the 3h term as h goes to 0?");
  assert.ok(view.transcript.some((t) => t.role === "note" && /rewritten/.test(t.text)));
});

test("a repair that still leaks falls back to a generic question", async () => {
  const { tutor, runner, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect", "It's 6x + 2."), verdict("incorrect", "Fine: 6x+2."));
  const view = await tutor.attempt(problemId, "no idea, 5x?", null);
  assert.equal(textOf(view.transcript.at(-1)), LEAK_FALLBACK);
});

test("the full solution is shown only after every hint, and must still be explained", async () => {
  const { tutor, runner, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect", "Try expanding."));
  await tutor.attempt(problemId, "x^2", null);
  await assert.rejects(tutor.reveal(problemId), TutorError);
  for (let i = 0; i < 3; i++) await tutor.hint(problemId);
  runner.tutorReplies.push({ tutor_message: "Step 1: expand (x+h)^2..." });
  const view = await tutor.reveal(problemId);
  assert.equal(view.phase, "explain");
  assert.equal(view.outcome, "helped");
  assert.deepEqual(view.transcript.at(-1), { role: "tutor", text: "Step 1: expand (x+h)^2...", tag: "solution" });
  assert.ok(!view.transcript.some((e) => /Asked for the full solution/.test(textOf(e))), "the Solution label replaces the request line");
});
