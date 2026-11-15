import assert from "node:assert/strict";
import { test } from "node:test";
import { TutorError } from "../src/tutor/errors.ts";
import { XP } from "../src/tutor/xp.ts";
import * as moves from "../src/tutor/moves.ts";
import type { ReflectionGrade } from "../src/tutor/reflection.ts";
import { check, LIMIT, passCheck, POWER, must, setup, solve, verdict } from "./fixtures.ts";

const reflected = (grade: ReflectionGrade, tutor_message: string) => ({ assessment: "graded", ...grade, tutor_message });

test("Confidence Checks bracket the homework: one before any work, one after every problem, compared with the work", async () => {
  const { tutor, runner, store, problems, assignmentId } = await setup();
  let c = must(tutor.confidence(assignmentId));
  assert.deepEqual([c.start, c.end, c.lastPosition], [{ status: "open" }, { status: "locked" }, 4]);
  await assert.rejects(async () => tutor.rateConfidence(assignmentId, "start", { [LIMIT]: 3 }), /Rate your confidence with Power rule/, "every type needs a rating");
  await assert.rejects(async () => tutor.rateConfidence(assignmentId, "end", { [LIMIT]: 3, [POWER]: 3 }), /Finish every problem first/);

  const before = store.totalXp();
  tutor.rateConfidence(assignmentId, "start", { [LIMIT]: 1, [POWER]: 3 });
  assert.equal(store.totalXp() - before, XP.confidenceCheck);
  assert.deepEqual(must(tutor.confidence(assignmentId)).start, { status: "done", ratings: { [LIMIT]: 1, [POWER]: 3 } });
  await assert.rejects(async () => tutor.rateConfidence(assignmentId, "start", { [LIMIT]: 1, [POWER]: 3 }), /already done/);
  await assert.rejects(async () => tutor.rateConfidence(assignmentId, "start", { [LIMIT]: 7, [POWER]: 3 }), /already done/);

  // Limit definition: both solved alone and its Transfer Check passed. Power rule: its Transfer Check missed.
  for (const p of problems) await solve(tutor, runner, p.id);
  await passCheck(tutor, runner, assignmentId, LIMIT);
  const missed = await check(tutor, runner, assignmentId, POWER, "incorrect");
  tutor.skipTransfer(missed.id);

  tutor.rateConfidence(assignmentId, "end", { [LIMIT]: 2, [POWER]: 3 });
  c = must(tutor.confidence(assignmentId));
  assert.equal(c.end.status, "done");
  assert.deepEqual((c.end.status === "done" ? c.end.results : []).map((r) => [r.label, r.start, r.end, r.evidenceText, r.call]), [
    ["Limit definition of the derivative", 1, 2, "Passed its Transfer Check", "calibrated"],
    ["Power rule", 3, 3, "Missed its Transfer Check", "overconfident"],
  ]);
  assert.deepEqual(tutor.summary(assignmentId).skillConfidence, { rose: 1, matched: 1, total: 2 });
});

test("the starting Confidence Check closes once work begins, since a late prediction isn't one", async () => {
  const { tutor, runner, problemId, assignmentId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect"));
  await tutor.attempt(problemId, "x", null);
  assert.deepEqual(must(tutor.confidence(assignmentId)).start, { status: "skipped" });
  await assert.rejects(async () => tutor.rateConfidence(assignmentId, "start", { [LIMIT]: 2, [POWER]: 2 }), /only for before you begin/);
});

test("confidence ratings are counted toward calibration; only a sure answer that's wrong gets a note", async () => {
  const { tutor, runner, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect"));
  const certainButWrong = await tutor.attempt(problemId, "3x^2 + 3h^2", 3);
  runner.tutorReplies.push(verdict("partial"));
  await tutor.attempt(problemId, "3x^2 + 6xh + 3h^2", 2);
  runner.tutorReplies.push(verdict("correct"));
  const guessedRight = await tutor.attempt(problemId, "6x + 2", 1);
  assert.equal(certainButWrong.transcript.filter((e) => e.role === "sureButWrong").length, 1);
  assert.ok(!guessedRight.transcript.some((e) => e.role === "note"), "no calibration note");
  assert.equal(guessedRight.transcript.filter((e) => e.role === "sureButWrong").length, 1, "the note stays with the answer it was about");
  assert.deepEqual(tutor.progress().calibration, { calibrated: 1, total: 3 });
});

test("a preset goal is checked as the learner works, and pays its XP once, the moment it's reached", async () => {
  const { tutor, runner, problems, assignmentId } = await setup();
  tutor.setGoal(assignmentId, { kind: "solo" });
  assert.deepEqual(tutor.assignmentView(assignmentId).goal, { text: "Solve at least one problem without hints", xp: XP.goal, tracked: true, status: "open", progress: "No problem solved without hints yet." });

  await solve(tutor, runner, must(problems[0]).id);
  assert.deepEqual(tutor.assignmentView(assignmentId).goal, { text: "Solve at least one problem without hints", xp: XP.goal, tracked: true, status: "met" });
  const xp = tutor.summary(assignmentId).xp;
  assert.equal(xp, XP.solvedIndependently + XP.firstTry + XP.goal);

  await solve(tutor, runner, must(problems[1]).id);
  assert.equal(tutor.summary(assignmentId).xp - xp, XP.solvedIndependently + XP.firstTry, "the goal pays once");
  await assert.rejects(async () => tutor.checkOwnGoal(assignmentId, true), TutorError, "a tracked goal isn't self-checked");
});

test("a goal the learner wrote, before goals were presets only, is checked by the learner at wrap-up; then the summary and reflection", async () => {
  const { tutor, runner, store, problemId, assignmentId } = await setup();
  store.setGoal(assignmentId, "Finish without the full solution", "custom");
  assert.deepEqual(tutor.assignmentView(assignmentId).goal, { text: "Finish without the full solution", xp: XP.goal, tracked: false, status: "open" });
  await solve(tutor, runner, problemId);

  let summary = tutor.summary(assignmentId);
  assert.deepEqual([summary.problems, summary.finished, summary.solvedIndependently, summary.checks], [4, 1, 1, { passed: 0, total: 2 }]);
  assert.equal(summary.next, "Next: finish problem 2.");
  const before = summary.xp;
  assert.equal(must(tutor.checkOwnGoal(assignmentId, false).goal).status, "not_met");
  summary = tutor.checkOwnGoal(assignmentId, true);
  assert.equal(must(summary.goal).status, "met");
  assert.equal(summary.xp, before + XP.goal);
  assert.equal(tutor.checkOwnGoal(assignmentId, true).xp, before + XP.goal, "only once");

  // A general reflection: nothing specific, no cause, no plan.
  runner.tutorReplies.push(reflected({ specific: false, cause: false, plan: false }, "Which problem was hardest, and why?"));
  summary = await tutor.reflect(assignmentId, "It went fine.");
  assert.equal(summary.xp, before + XP.goal, "writing anything isn't reflecting");
  assert.deepEqual(summary.reflection, { text: "It went fine.", graded: true, grade: { specific: false, cause: false, plan: false }, feedback: "Which problem was hardest, and why?" });
  const request = must(runner.calls.at(-1));
  assert.equal(request.schema, moves.REFLECTION_SCHEMA);
  assert.match(request.message, /Find f'\(x\) for f\(x\) = 3x\^2 \+ 2x\./, "the tutor sees the homework, to tell specific from general");
  assert.equal(request.sessionId, null, "outside any problem's session");

  runner.tutorReplies.push(reflected({ specific: true, cause: true, plan: false }, "What will you do next time?"));
  summary = await tutor.reflect(assignmentId, "Expanding (x+h)^2 carefully on problem 1 was the key.");
  assert.equal(summary.xp, before + XP.goal + XP.reflection.specific + XP.reflection.cause);
  runner.tutorReplies.push(reflected({ specific: true, cause: false, plan: true }, "Strong plan."));
  summary = await tutor.reflect(assignmentId, "Next time I'll expand first.");
  assert.equal(summary.xp, before + XP.goal + XP.reflection.specific + XP.reflection.cause + XP.reflection.plan, "a revision earns only the parts not earned before");
  assert.deepEqual(summary.reflectionParts.map((p) => p.earned), [true, true, true]);
  assert.equal(summary.reflection?.text, "Next time I'll expand first.");
});

test("progress counts every list item but reviews and the wrap-up: G, both Cs, the problems, and the Transfer Checks", async () => {
  const { tutor, runner, problems, assignmentId } = await setup();
  assert.deepEqual(tutor.assignmentView(assignmentId).progress, { done: 0, total: 1 + 2 + 4 + 2 });
  tutor.setGoal(assignmentId, { kind: "finish" });
  assert.equal(tutor.assignmentView(assignmentId).progress.done, 1, "setting a goal finishes G");
  await solve(tutor, runner, must(problems[0]).id);
  assert.equal(tutor.assignmentView(assignmentId).progress.done, 3, "the work began, so the starting Confidence Check is closed, and problem 1 is done");
});
