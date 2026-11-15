import assert from "node:assert/strict";
import { test } from "node:test";
import { TutorError } from "../src/tutor/errors.ts";
import * as moves from "../src/tutor/moves.ts";
import { REVIEW_GAPS } from "../src/tutor/spacing.ts";
import { XP } from "../src/tutor/xp.ts";
import type { CheckSlot, ProblemView } from "../src/tutor/views.ts";
import { check, graded, HOMEWORK, LIMIT, passCheck, POWER, must, setup, solve, verdict } from "./fixtures.ts";

/** The problem a Transfer Check is on now: its first, or the last new one after a miss. */
const variant = (view: ProblemView): string => view.transcript.flatMap((e) => (e.role === "problem" ? [e.text] : [])).at(-1) ?? view.statement;
const status = (slot: CheckSlot | undefined) => must(slot).status;

test("each question type gets one Transfer Check, listed after its last problem and opened once the type is done", async () => {
  const { tutor, runner, store, problems, assignmentId } = await setup();
  tutor.setGoal(assignmentId, { kind: "check" });
  let slots = tutor.checks(assignmentId);
  assert.deepEqual(slots.map((c) => [c.skill, c.afterPosition, c.status]), [[POWER, 3, "locked"], [LIMIT, 4, "locked"]], "sorted by where they fall in the homework");
  await assert.rejects(tutor.startCheck(assignmentId, POWER), /Finish problems 2 and 3 first/);

  await solve(tutor, runner, must(problems[1]).id);
  await solve(tutor, runner, must(problems[2]).id);
  assert.equal(status(tutor.checks(assignmentId)[0]), "open");
  const opened = await tutor.startCheck(assignmentId, POWER);
  assert.deepEqual([opened.kind, opened.phase, opened.hintAvailable], ["check", "transfer", false]);
  assert.match(variant(opened), /4x\^2/);
  assert.equal(status(tutor.checks(assignmentId)[0]), "inProgress");
  assert.equal((await tutor.startCheck(assignmentId, POWER)).id, opened.id, "reopening resumes the same check");
  assert.ok(must(store.assignment(assignmentId)).problems.every((p) => p.kind !== "check"), "a check isn't a homework problem");

  const before = store.totalXp();
  runner.tutorReplies.push(verdict("correct"));
  const passed = await tutor.transfer(opened.id, "8x + 1", null);
  assert.deepEqual([passed.phase, passed.outcome], ["explain", "solo"], "a pass asks what carried over");
  assert.equal(store.totalXp() - before, XP.transferSolved + XP.goal, "plus the goal it reached");
  assert.equal(must(tutor.assignmentView(assignmentId).goal).status, "met");
  runner.tutorReplies.push(graded(4, "You saw the power rule carry over."));
  const explained = await tutor.explain(opened.id, "Same power rule: bring the exponent down and lower it by one.");
  assert.equal(explained.phase, "done");
  assert.match(must(runner.calls.at(-1)).message, /what carried over/);
  assert.match(must(runner.calls.at(-1)).message, /4x\^2/, "the explanation is about the new problem");
  slots = tutor.checks(assignmentId);
  const slot = must(slots[0]);
  assert.deepEqual(slot.status === "done" && slot.passed, true);
  assert.deepEqual(tutor.summary(assignmentId).checks, { passed: 1, total: 2 });
});

test("a problem that had its own check before Transfer Checks moved into the list counts as its type's check", async () => {
  const { tutor, store, problems, assignmentId } = await setup();
  for (const p of [must(problems[0]), must(problems[3])]) store.updateProblem(p.id, { state: { ...p.state, phase: "done", transferPassed: true } });
  const slot = must(tutor.checks(assignmentId).find((c) => c.skill === LIMIT));
  assert.deepEqual(slot, { skill: LIMIT, label: "Limit definition of the derivative", afterPosition: 4, status: "done", passed: true, problemId: null });
  await assert.rejects(tutor.startCheck(assignmentId, LIMIT), /already done/);
});

test("a missed Transfer Check problem is replaced with a new variant, never a repeat", async () => {
  const { tutor, runner, problems, assignmentId } = await setup();
  await solve(tutor, runner, must(problems[0]).id);
  await solve(tutor, runner, must(problems[3]).id);
  const view = await check(tutor, runner, assignmentId, LIMIT, "incorrect");
  assert.equal(view.phase, "transfer");
  assert.match(variant(view), /5x\^2/);
  const twinCall = must(runner.calls.filter((c) => c.schema === moves.TWIN_SCHEMA).at(-1));
  assert.match(twinCall.system, /4x\^2 \+ x/, "the earlier variant is listed as one to avoid");
  assert.equal(view.skipTransferAvailable, true);
  const skipped = tutor.skipTransfer(view.id);
  assert.deepEqual([skipped.phase, skipped.outcome], ["done", "missed"], "a check that isn't passed asks for no explanation");
  const slot = must(tutor.checks(assignmentId).find((c) => c.skill === LIMIT));
  assert.equal(slot.status === "done" && slot.passed, false);
});

test("a finished question type comes back for review after problems of other types, within the session", async () => {
  const { tutor, runner, store, problems, assignmentId } = await setup();
  const p1 = must(problems[0]);
  const p2 = must(problems[1]);
  const p3 = must(problems[2]);
  const p4 = must(problems[3]);
  const limitAfter3 = { skill: LIMIT, label: "Limit definition of the derivative", afterPosition: 3 };
  assert.deepEqual(tutor.reviewQueue(assignmentId), { due: [], upcoming: [limitAfter3] }, "planned from the start: problems 2 and 3 are of another type");
  await solve(tutor, runner, p1.id);
  assert.deepEqual(tutor.reviewQueue(assignmentId), { due: [], upcoming: [limitAfter3] }, `due after ${REVIEW_GAPS[0]} problems of another type`);

  await solve(tutor, runner, p2.id);
  await solve(tutor, runner, p3.id);
  let queue = tutor.reviewQueue(assignmentId);
  assert.deepEqual(queue.due.map((d) => d.skill), [LIMIT], "due after two problems of another type");
  assert.deepEqual(queue.upcoming, [], "power's Transfer Check comes next and counts as its review, and one problem is left");
  await assert.rejects(tutor.startReview(assignmentId, POWER), TutorError, "not due yet");

  const review = await tutor.startReview(assignmentId, LIMIT);
  assert.equal(review.kind, "review");
  assert.equal(review.hintAvailable, false);
  assert.equal((await tutor.startReview(assignmentId, LIMIT)).id, review.id, "reopening resumes the same review");
  runner.tutorReplies.push(verdict("correct"));
  const done = await tutor.attempt(review.id, "10x + 1", null);
  assert.equal(done.phase, "done");
  assert.equal(must(store.typeReview(assignmentId, LIMIT)).step, 1, "a success spaces the next review further out");

  await passCheck(tutor, runner, assignmentId, POWER);
  assert.equal(must(store.typeReview(assignmentId, POWER)).step, 1, "a passed Transfer Check counts as a review of its type");

  await solve(tutor, runner, p4.id);
  assert.deepEqual(tutor.reviewQueue(assignmentId), { due: [], upcoming: [] }, "no closing round: the Transfer Checks close each type");
  assert.deepEqual(tutor.summary(assignmentId).reviews, { right: 1, total: 1 });
});

test("a homework with one question type has no reviews: every problem already practices it", async () => {
  const { tutor, runner, store, problems, assignmentId } = await setup({
    ...HOMEWORK,
    skills: [{ id: "power", label: "Power rule" }],
    problems: HOMEWORK.problems.slice(1, 3),
  });
  await solve(tutor, runner, must(problems[0]).id);
  await solve(tutor, runner, must(problems[1]).id);
  assert.deepEqual(store.typeReviews(assignmentId), []);
  assert.deepEqual(tutor.reviewQueue(assignmentId), { due: [], upcoming: [] });
  assert.deepEqual(tutor.checks(assignmentId).map((c) => [c.afterPosition, c.status]), [[2, "open"]], "one Transfer Check, at the end");
});

test("a missed review or Transfer Check shows its solution only when asked", async () => {
  const { tutor, runner, problems, assignmentId } = await setup();
  for (const p of problems.slice(0, 3)) await solve(tutor, runner, p.id);
  const review = await tutor.startReview(assignmentId, LIMIT);
  runner.tutorReplies.push(verdict("incorrect", "Recheck how you expanded the square."));
  let view = await tutor.attempt(review.id, "wrong", null);
  assert.match(must(runner.calls.at(-1)).message, /without giving the fix or the answer/);
  assert.equal(view.revealAvailable, true);
  view = await tutor.reveal(review.id);
  assert.deepEqual([view.phase, view.revealAvailable, view.transcript.at(-1)], ["done", false, { role: "tutor", text: "What would you try next?", tag: "solution" }]);

  const missed = await check(tutor, runner, assignmentId, POWER, "incorrect");
  const lastProblem = variant(missed);
  const ended = tutor.skipTransfer(missed.id);
  assert.equal(ended.revealAvailable, true);
  await tutor.reveal(missed.id);
  assert.ok(must(runner.calls.at(-1)).message.includes(lastProblem), "the solution is for the check's last new problem");
  assert.doesNotMatch(must(runner.calls.at(-1)).message, /explains it back/, "a finished check has no explain-back");
});
