import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_BKT, evidenceWeight, HELPED_WEIGHTS, MASTERED, masteryPercent, updateMastery } from "../src/tutor/bkt.ts";
import { findLeak, normalizeMath } from "../src/tutor/leak.ts";
import { apply, HINT_WAIT_MS, hintAvailable, initialState, MAX_HINT_LEVEL, revealAvailable } from "../src/tutor/policy.ts";
import type { ProblemState, TutorEvent } from "../src/tutor/policy.ts";
import { XP, xpFor } from "../src/tutor/xp.ts";

const run = (events: TutorEvent[], state: ProblemState = initialState()) => events.reduce(apply, state);

test("hints are open right away, and a configured wait is measured from the last answer", () => {
  const fresh = initialState();
  assert.equal(HINT_WAIT_MS, 0);
  assert.equal(hintAvailable(fresh), true, "no wait by default");
  assert.equal(hintAvailable(fresh, 0, 60_000), false, "a wait, if one is set, holds the hint back");
  assert.equal(hintAvailable(run([{ kind: "attempt", verdict: "incorrect" }]), 60_000, 60_000), true);
});

test("the full solution unlocks only after the whole hint ladder, and still requires an explain-back", () => {
  const climbed = run([{ kind: "attempt", verdict: "incorrect" }, ...Array(MAX_HINT_LEVEL).fill({ kind: "hint" })]);
  assert.equal(hintAvailable(climbed), false);
  assert.equal(revealAvailable(climbed), true);
  assert.throws(() => apply(run([{ kind: "attempt", verdict: "incorrect" }]), { kind: "reveal" }));
  const revealed = apply(climbed, { kind: "reveal" });
  assert.equal(revealed.phase, "explain");
  assert.equal(revealed.solvedIndependently, false);
  assert.equal(revealAvailable(revealed), false, "once is enough");
});

test("a missed review or Transfer Check offers its solution, but only on request", () => {
  const missedReview = apply(initialState("review"), { kind: "attempt", verdict: "incorrect" });
  assert.equal(revealAvailable(missedReview), true);
  assert.equal(revealAvailable(apply(initialState("review"), { kind: "attempt", verdict: "correct" })), false);
  const shown = apply(missedReview, { kind: "reveal" });
  assert.deepEqual([shown.phase, shown.revealed], ["done", true], "the review stays over");
  let check = initialState("check");
  for (let i = 0; i < MAX_TRANSFER_TRIES; i++) check = apply(check, { kind: "transfer", verdict: "incorrect" });
  assert.equal(revealAvailable(check), true);
  assert.equal(revealAvailable(apply(initialState("check"), { kind: "transfer", verdict: "correct" })), false);
});

test("solving without hints counts as independent; one explanation of any quality finishes the problem", () => {
  const solved = run([{ kind: "attempt", verdict: "partial" }, { kind: "attempt", verdict: "correct" }]);
  assert.equal(solved.phase, "explain");
  assert.equal(solved.solvedIndependently, true);
  assert.equal(apply(solved, { kind: "explanation", soloLevel: 1 }).phase, "done", "the prompt doesn't come back");
  assert.equal(apply(solved, { kind: "explanation", soloLevel: 4 }).phase, "done", "transfer comes later, as a Transfer Check");
  assert.equal(apply(solved, { kind: "skipExplanation" }).phase, "done", "the explanation is optional");
  assert.equal(xpFor(solved, { kind: "skipExplanation" }), 0, "but skipping earns nothing");
});

test("XP comes only from correct answers, more without hints, and never penalizes hints", () => {
  const fresh = initialState();
  assert.equal(xpFor(fresh, { kind: "attempt", verdict: "incorrect" }), 0, "a wrong answer earns nothing");
  assert.equal(xpFor(fresh, { kind: "attempt", verdict: "partial" }), 0, "nor does an unfinished one");
  assert.equal(xpFor(fresh, { kind: "attempt", verdict: "correct" }), XP.solvedIndependently);
  const hinted = run([{ kind: "attempt", verdict: "incorrect" }, { kind: "hint" }]);
  assert.equal(xpFor(hinted, { kind: "attempt", verdict: "correct" }), XP.solvedWithHints);
  assert.ok(XP.solvedWithHints > 0 && XP.solvedWithHints < XP.solvedIndependently);
  assert.equal(xpFor(fresh, { kind: "hint" }), 0);
  assert.equal(xpFor(fresh, { kind: "attempt", verdict: "no_attempt" }), 0);
  assert.ok(xpFor(fresh, { kind: "explanation", soloLevel: 1 }) > 0, "answering earns XP");
  assert.ok(xpFor(fresh, { kind: "explanation", soloLevel: 4 }) > xpFor(fresh, { kind: "explanation", soloLevel: 2 }));
});

test("BKT mastery rises with unassisted successes and falls with errors", () => {
  let p = 0.2;
  for (let i = 0; i < 4; i++) p = updateMastery(p, true);
  assert.ok(p > 0.9, `after four successes: ${p}`);
  assert.ok(updateMastery(0.5, false) < 0.5);
  assert.equal(masteryPercent(DEFAULT_BKT.pInit), 0, "a fresh skill starts at 0%");
  assert.equal(masteryPercent(0.05), 0, "and never shows below it");
  assert.equal(masteryPercent(MASTERED), 100);
});

test("help still raises mastery, by less the more help it took, and a miss while helped costs nothing", () => {
  const full = updateMastery(0.3, true);
  assert.equal(updateMastery(0.3, true, 0.5), 0.3 + 0.5 * (full - 0.3));
  assert.equal(evidenceWeight(initialState(), false), 1, "the first unhinted try counts in full");
  const afterTry = run([{ kind: "attempt", verdict: "incorrect" }]);
  assert.equal(evidenceWeight(afterTry, true), HELPED_WEIGHTS[0]);
  const hinted = run([{ kind: "hint" }, { kind: "hint" }], afterTry);
  assert.equal(evidenceWeight(hinted, true), HELPED_WEIGHTS[2]);
  assert.ok(HELPED_WEIGHTS[2] < HELPED_WEIGHTS[0] && HELPED_WEIGHTS[2] > 0);
  assert.equal(evidenceWeight(hinted, false), 0);
  assert.equal(evidenceWeight(initialState("review"), false), 1, "a review counts in full");
});

test("a discussion question has no answer to check: the learner talks it through, then marks it done", () => {
  const fresh = initialState("discussion");
  assert.equal(fresh.phase, "discuss");
  assert.equal(hintAvailable(fresh, HINT_WAIT_MS), false);
  assert.throws(() => apply(fresh, { kind: "attempt", verdict: "correct" }));
  const talked = apply(fresh, { kind: "discuss" });
  assert.equal(talked.phase, "discuss");
  assert.equal(apply(talked, { kind: "finishDiscussion" }).phase, "done");
  assert.equal(xpFor(fresh, { kind: "discuss" }), 0, "outside the game");
});

test("math normalization ignores spacing, delimiters, and superscript style", () => {
  assert.equal(normalizeMath("\\(6x + 2\\)"), normalizeMath("6x+2"));
  assert.equal(normalizeMath("3x² + 6xh"), normalizeMath("3x^{2}+6xh"));
});

test("the leak guard flags unreached results but not what the learner already wrote", () => {
  const secrets = ["6x + 2", "3x^2 + 6xh + 3h^2"];
  assert.equal(findLeak("So the derivative is \\(6x+2\\).", secrets), "6x + 2");
  assert.equal(findLeak("Expand it: 3x² + 6xh + 3h².", secrets), "3x^2 + 6xh + 3h^2");
  assert.equal(findLeak("What do you get when you expand (x+h)(x+h)?", secrets), undefined);
  assert.equal(findLeak("Yes, 6x + 2 is right.", secrets, "I got 6x+2"), undefined);
  assert.equal(findLeak("x", ["x"]), undefined, "trivial secrets are ignored");
});

// ---------- Transfer, review, calibration, scheduling ----------

import { calibrationSummary, judgeCall, judgeSkillCall, SKILL_CALL_NOTES } from "../src/tutor/calibration.ts";
import { MAX_TRANSFER_TRIES, skipTransferAvailable } from "../src/tutor/policy.ts";
import { nextStep, REVIEW_GAPS, reviewGap } from "../src/tutor/spacing.ts";
import { GOALS, goalKind } from "../src/tutor/goals.ts";

/** A Transfer Check opens straight onto its new problem. */
const atTransfer = () => initialState("check");

test("the transfer check closes on an unassisted solve, or after the last variant", () => {
  assert.deepEqual(
    [apply(atTransfer(), { kind: "transfer", verdict: "correct" })].map((s) => [s.phase, s.transferPassed]),
    [["done", true]],
  );
  let s = atTransfer();
  for (let i = 1; i < MAX_TRANSFER_TRIES; i++) {
    s = apply(s, { kind: "transfer", verdict: "incorrect" });
    assert.equal(s.phase, "transfer", `still open after miss ${i}`);
  }
  s = apply(s, { kind: "transfer", verdict: "incorrect" });
  assert.deepEqual([s.phase, s.transferPassed], ["done", false]);
  assert.equal(apply(atTransfer(), { kind: "transfer", verdict: "no_attempt" }).transferTries, 0, "asking for help isn't a try");
});

test("hints are never available during the transfer check or a review", () => {
  assert.equal(hintAvailable(atTransfer(), HINT_WAIT_MS), false);
  const review = apply(initialState("review"), { kind: "attempt", verdict: "incorrect" });
  assert.equal(hintAvailable(initialState("review"), HINT_WAIT_MS), false);
  assert.equal(revealAvailable(initialState("review")), false);
  assert.deepEqual([review.phase, review.solvedIndependently], ["done", false], "a review is one try");
});

test("finishing the transfer check early needs one try first", () => {
  assert.equal(skipTransferAvailable(atTransfer()), false);
  assert.throws(() => apply(atTransfer(), { kind: "skipTransfer" }));
  const missed = apply(atTransfer(), { kind: "transfer", verdict: "incorrect" });
  assert.deepEqual([apply(missed, { kind: "skipTransfer" }).phase, apply(missed, { kind: "skipTransfer" }).transferPassed], ["done", false]);
});

test("transfer and review XP reward unassisted work", () => {
  assert.equal(xpFor(atTransfer(), { kind: "transfer", verdict: "correct" }), XP.transferSolved);
  assert.equal(xpFor(atTransfer(), { kind: "transfer", verdict: "incorrect" }), 0);
  assert.equal(xpFor(initialState("review"), { kind: "attempt", verdict: "correct" }), XP.reviewCorrect);
  assert.equal(xpFor(initialState("review"), { kind: "attempt", verdict: "incorrect" }), 0);
});

test("confidence calls compare how sure the learner felt with how the work turned out", () => {
  assert.equal(judgeCall(3, "incorrect"), "overconfident");
  assert.equal(judgeCall(1, "correct"), "underconfident");
  assert.equal(judgeCall(1, "partial"), "underconfident", "error-free partial work counts as right so far");
  assert.equal(judgeCall(2, "incorrect"), "calibrated");
  assert.equal(judgeCall(3, "correct"), "calibrated");
  assert.equal(judgeCall(undefined, "correct"), null);
  assert.equal(judgeCall(3, "no_attempt"), null);
  assert.deepEqual(calibrationSummary(["calibrated", "overconfident", null, "calibrated"]), { calibrated: 2, total: 3 });
  assert.equal(judgeSkillCall(3, "weak"), "overconfident");
  assert.equal(judgeSkillCall(1, "strong"), "underconfident");
  assert.equal(judgeSkillCall(2, "weak"), "calibrated");
  assert.equal(judgeSkillCall(3, "mixed"), "calibrated");
  assert.doesNotMatch(Object.values(SKILL_CALL_NOTES).join(" "), /smart|talent|natural/i);
});

test("in-session reviews space out after each success and come back sooner after a miss", () => {
  assert.equal(reviewGap(0), REVIEW_GAPS[0]);
  assert.ok(reviewGap(nextStep(0, true)) > reviewGap(0));
  const last = REVIEW_GAPS.length - 1;
  assert.equal(nextStep(last, true), last, "the longest gap repeats");
  assert.equal(nextStep(last, false), 0);
});

test("goals saved as text before presets were tracked are still recognized", () => {
  assert.equal(goalKind("Solve at least one problem without hints", null), "solo");
  assert.equal(goalKind("Get through it", null), "custom");
  assert.equal(goalKind(null, null), null);
  assert.equal(new Set(GOALS.map((g) => g.id)).size, GOALS.length);
});

import * as moves from "../src/tutor/moves.ts";
import { TUTOR_SYSTEM } from "../src/tutor/prompt.ts";

// Claude Code records a conversation's system prompt on its first request and reuses it on
// every resume, so anything that changes per turn must travel in the message.
test("every tutoring move keeps the same system prompt and carries its own context in the message", () => {
  const plan = { final_answer: "6x + 2", steps: [{ description: "expand", result: "3x^2 + 6xh" }], misconceptions: [] };
  const problem = { id: "p", assignmentId: "a", position: 1, kind: "homework" as const, statement: "Differentiate 3x^2 + 2x.", skill: "rules" as const,
    plan, state: initialState(), sessionId: "s", openedAt: null, twin: null, sourceProblemId: null };
  const twin = { statement: "Differentiate 4x^2 + x.", plan: { ...plan, final_answer: "8x + 1" } };
  const requests = [
    moves.evaluateRequest(problem, "work"),
    moves.hintRequest(problem, 2),
    moves.revealRequest(problem),
    moves.explainRequest(problem, "because"),
    moves.transferEvaluateRequest(problem, twin, "8x + 1"),
    moves.reviewEvaluateRequest(problem, "work"),
    moves.leakRepairRequest(problem, "6x + 2", moves.MESSAGE_SCHEMA),
  ];
  for (const req of requests) {
    assert.equal(req.system, TUTOR_SYSTEM);
    assert.equal(req.sessionId, "s");
    assert.match(req.message, /\[This turn\]/);
  }
  assert.match(requests[1].message, /State the rule or fact that fills the gap/);
  assert.match(requests[1].message, /specific knowledge the student's work shows they are missing/, "a hint starts from what the student lacks");
  assert.match(requests[1].message, /don't ask any questions/);
  assert.equal(requests[1].schema, moves.HINT_SCHEMA);
  assert.deepEqual(Object.keys((moves.HINT_SCHEMA as { properties: object }).properties), ["gap", "tutor_message"], "the diagnosis comes before the hint");
  assert.match(requests[2].message, /Watch out:/, "the solution names the usual mistake");
  assert.match(requests[2].message, /Key idea:/, "and the idea behind the method");
  assert.match(requests[2].message, /tersely/, "in the same compact style as everything else");
  assert.match(requests[3].message, /4 = ideas connected/);
  assert.match(requests[4].message, /4x\^2 \+ x/, "the transfer problem is in the message");
  assert.match(requests[4].message, /8x \+ 1/, "with its private solution");
});
