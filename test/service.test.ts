import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { AgentRunner, TurnRequest, TurnResult } from "../src/runners/types.ts";
import { Store } from "../src/store.ts";
import { updateMastery } from "../src/tutor/bkt.ts";
import * as moves from "../src/tutor/moves.ts";
import { REPLY_SCHEMA } from "../src/tutor/prompt.ts";
import { REVIEW_GAPS } from "../src/tutor/spacing.ts";
import { LEAK_FALLBACK, Tutor, TutorError } from "../src/tutor/tutor.ts";
import { XP } from "../src/tutor/xp.ts";

const PLAN = {
  final_answer: "6x + 2",
  steps: [
    { description: "expand f(x+h)", result: "3x^2 + 6xh + 3h^2 + 2x + 2h" },
    { description: "simplify the quotient", result: "6x + 3h + 2" },
  ],
  misconceptions: ["(x+h)^2 = x^2 + h^2"],
};

const LIMIT = "limit-definition-of-the-derivative";
const POWER = "power-rule";

/** Two question types, interleaved; the last problem names an unknown type. */
const HOMEWORK = {
  looks_like_homework: true,
  note: null,
  title: "HW 2.1",
  skills: [{ id: "limit-def", label: "Limit definition of the derivative" }, { id: "power", label: "Power rule" }],
  problems: [
    { statement: "Find f'(x) for f(x) = 3x^2 + 2x.", gradable: true, skill: "limit-def" },
    { statement: "Differentiate x^5.", gradable: true, skill: "power" },
    { statement: "Differentiate x^7.", gradable: true, skill: "power" },
    { statement: "Odd one", gradable: true, skill: "algebra" },
  ],
};

/** Answers each request by its schema, with tutor replies taken from a queue. */
class FakeRunner implements AgentRunner {
  readonly id = "claude";
  readonly readsFiles = true;
  calls: TurnRequest[] = [];
  tutorReplies: Record<string, unknown>[] = [];
  extract: Record<string, unknown> = HOMEWORK;
  twins = 0;

  async available() {
    return { ok: true };
  }

  async turn(req: TurnRequest): Promise<TurnResult> {
    this.calls.push(req);
    let data: unknown;
    if (req.schema === moves.EXTRACT_SCHEMA) {
      data = this.extract;
    } else if (req.schema === moves.PLAN_SCHEMA) {
      data = PLAN;
    } else if (req.schema === moves.TWIN_SCHEMA) {
      this.twins++;
      data = { statement: `Find f'(x) for f(x) = ${this.twins + 3}x^2 + x.`, final_answer: `${2 * (this.twins + 3)}x + 1`, steps: [], misconceptions: [] };
    } else {
      data = this.tutorReplies.shift() ?? { tutor_message: "What would you try next?" };
    }
    return { sessionId: req.sessionId ?? "sess-1", text: JSON.stringify(data), data, durationMs: 1 };
  }
}

const verdict = (step_verdict: string, tutor_message = "Noted.") => ({ tutor_message, step_verdict, misconception: null });

async function setup(extract?: Record<string, unknown>) {
  const store = new Store(":memory:");
  const runner = new FakeRunner();
  if (extract) runner.extract = extract;
  // No hint wait here; the wait has its own test.
  const tutor = new Tutor(store, () => runner, { hintWaitMs: 0 });
  const assignmentId = await tutor.createAssignment({ text: "HW" });
  const problems = store.assignment(assignmentId)!.problems;
  return { store, runner, tutor, problems, problemId: problems[0].id, assignmentId };
}

/** Solves a homework problem on the first try and explains it, which finishes it. */
async function solve(tutor: Tutor, runner: FakeRunner, problemId: string) {
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("correct"), { assessment: "connected", score: 4, tutor_message: "You connected them." });
  await tutor.attempt(problemId, "6x + 2");
  return tutor.explain(problemId, "The h terms vanish in the limit because we divide first.");
}

/** Opens a question type's Transfer Check and answers its first problem. */
async function check(tutor: Tutor, runner: FakeRunner, assignmentId: string, skill: string, result = "correct") {
  const view = await tutor.startCheck(assignmentId, skill);
  runner.tutorReplies.push(verdict(result));
  return tutor.transfer(view.id, "8x + 1");
}

test("homework becomes stored problems, sorted into the question types the tutor named", async () => {
  const { store, tutor, assignmentId } = await setup();
  const a = store.assignment(assignmentId)!;
  assert.equal(a.title, "HW 2.1");
  assert.equal(a.notice, null);
  assert.deepEqual(a.problems.map((p) => p.skill), [LIMIT, POWER, POWER, LIMIT], "an unknown type falls back to the first");
  assert.deepEqual(tutor.skills(assignmentId), [
    { id: LIMIT, label: "Limit definition of the derivative", percent: 0 },
    { id: POWER, label: "Power rule", percent: 0 },
  ]);
});

test("a question with no definite answer is kept, marked as not scored, and still discussed Socratically", async () => {
  const { store, tutor, runner, problems, assignmentId } = await setup({
    looks_like_homework: false,
    note: "It looks like a reading guide.",
    title: "Catcher in the Rye",
    skills: [],
    problems: [
      { statement: "What is your opinion of The Catcher in the Rye?", gradable: false, skill: "" },
      { statement: "In what year was it published?", gradable: true, skill: "facts" },
    ],
  });
  assert.match(store.assignment(assignmentId)!.notice!, /didn't look like homework \(it looks like a reading guide\)/);
  assert.match(store.assignment(assignmentId)!.notice!, /One question has no single right answer, so it isn't scored/);
  const [opinion] = problems;
  assert.deepEqual(problems.map((p) => p.kind), ["discussion", "homework"]);
  assert.deepEqual(tutor.skills(assignmentId).map((s) => s.id), ["problems"], "discussion questions aren't a skill");

  const plans = runner.calls.length;
  let view = await tutor.open(opinion.id);
  assert.equal(runner.calls.length, plans, "no private solution for a question without one answer");
  assert.equal(view.phase, "discuss");
  await assert.rejects(tutor.attempt(opinion.id, "It's good."), TutorError);
  await assert.rejects(tutor.hint(opinion.id), TutorError);

  runner.tutorReplies.push({ tutor_message: "What in the book makes you say that?" });
  view = await tutor.discuss(opinion.id, "Holden feels real to me.");
  assert.match(runner.calls.at(-1)!.message, /no single correct answer/);
  assert.equal(view.transcript.at(-1)!.text, "What in the book makes you say that?");
  assert.equal(view.xp, 0, "nothing is scored");
  view = tutor.finishDiscussion(opinion.id);
  assert.equal(view.phase, "done");
  assert.equal(tutor.summary(assignmentId).discussions, 1);
  assert.equal(tutor.summary(assignmentId).problems, 1, "only scored problems count in the stats");
});

test("an upload with no questions at all is turned away with the reason", async () => {
  const store = new Store(":memory:");
  const runner = new FakeRunner();
  runner.extract = { looks_like_homework: false, note: "It looks like a photo of a cat.", title: "", skills: [], problems: [] };
  const tutor = new Tutor(store, () => runner);
  await assert.rejects(tutor.createAssignment({ text: "meow" }), /doesn't look like homework \(it looks like a photo of a cat\), and it has no questions/);
  assert.deepEqual(store.listAssignments(), []);
});

test("restarting the session clears homework, XP, reviews, and skills", async () => {
  const { store, tutor, runner, problemId, assignmentId } = await setup();
  await solve(tutor, runner, problemId);
  store.setSetting("runner", "opencode");
  tutor.reset();
  assert.deepEqual(store.listAssignments(), []);
  assert.equal(store.totalXp(), 0);
  assert.deepEqual(store.typeReviews(assignmentId), []);
  assert.equal(store.setting("runner"), "opencode", "the chosen AI tool is a preference, not progress");
});

test("a hint opens a set time after the problem opens, and each answer restarts the wait", async () => {
  const store = new Store(":memory:");
  const runner = new FakeRunner();
  const tutor = new Tutor(store, () => runner, { hintWaitMs: 40 });
  const [p] = store.assignment(await tutor.createAssignment({ text: "HW" }))!.problems;
  let view = await tutor.open(p.id);
  assert.equal(view.hintAvailable, false);
  await assert.rejects(tutor.hint(p.id), /a minute after your last answer/);
  await sleep(60);
  assert.equal(tutor.view(p.id).hintAvailable, true);

  runner.tutorReplies.push(verdict("incorrect"));
  view = await tutor.attempt(p.id, "3x^2");
  assert.equal(view.hintAvailable, false, "the answer restarted the wait");
  assert.ok(Date.parse(view.hintUnlocksAt!) > Date.now());
  await sleep(60);
  view = await tutor.hint(p.id);
  assert.equal(view.hintLevel, 1);
  assert.equal(view.hintAvailable, true, "taking a hint doesn't restart it; only answers do");
});

test("the explanation is optional: skipping it finishes the problem without its XP", async () => {
  const { tutor, runner, store, problems, assignmentId } = await setup();
  const [p1, p2, p3] = problems;
  await tutor.open(p2.id);
  runner.tutorReplies.push(verdict("correct"));
  await tutor.attempt(p2.id, "5x^4");
  const before = store.totalXp();
  const view = tutor.skipExplanation(p2.id);
  assert.equal(view.phase, "done");
  assert.equal(store.totalXp(), before, "no explanation XP");
  assert.equal(view.transcript.at(-1)!.text, "Skipped the explanation");
  assert.throws(() => tutor.skipExplanation(p1.id), TutorError, "only during the explanation step");
  await solve(tutor, runner, p3.id);
  assert.equal(tutor.checks(assignmentId).find((c) => c.skill === POWER)!.available, true, "a skipped explanation still finishes the problem");
});

test("a hint request carries the errors already noted in the student's work", async () => {
  const { tutor, runner, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push({ tutor_message: "Not quite.", step_verdict: "incorrect", misconception: "Squared each term of x + h separately." });
  await tutor.attempt(problemId, "3x^2 + 3h^2");
  await tutor.hint(problemId);
  const request = runner.calls.at(-1)!;
  assert.equal(request.schema, moves.HINT_SCHEMA);
  assert.match(request.message, /Errors already noted in their work: Squared each term of x \+ h separately\./);
});

test("opening a problem prepares its private plan once", async () => {
  const { tutor, runner, problemId, store } = await setup();
  await tutor.open(problemId);
  await tutor.open(problemId);
  assert.equal(runner.calls.filter((c) => c.schema === moves.PLAN_SCHEMA).length, 1);
  assert.deepEqual(store.problem(problemId)!.plan, PLAN);
});

test("a full pass: attempt first, free hints, solve, then one explanation finishes the problem", async () => {
  const { tutor, runner, store, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect", "Powers don't distribute over sums. What is (x+h)(x+h)?"));
  let view = await tutor.attempt(problemId, "3x^2 + 3h^2", 2);
  assert.equal(view.xp, 0, "a wrong answer earns no XP");
  assert.equal(view.hintAvailable, true);
  assert.deepEqual(view.transcript.at(-1), { role: "tutor", text: "Powers don't distribute over sums. What is (x+h)(x+h)?", tag: "notQuite" });

  runner.tutorReplies.push({ gap: "How to expand a squared binomial.", tutor_message: "Expand (x+h)^2 first." });
  view = await tutor.hint(problemId);
  assert.equal(view.hintLevel, 1);
  assert.equal(view.xp, 0, "hints cost nothing");
  assert.deepEqual(view.transcript.at(-1), { role: "tutor", text: "Expand (x+h)^2 first.", tag: "hint" });
  assert.ok(!view.transcript.some((e) => /Asked for hint/.test(e.text)), "the Hint label replaces the request line");
  assert.deepEqual(store.events(problemId).find((e) => e.kind === "hint")!.payload, { level: 1, gap: "How to expand a squared binomial." }, "the diagnosed gap is kept");

  runner.tutorReplies.push(verdict("correct", "Right. Why does the h term vanish?"));
  view = await tutor.attempt(problemId, "6x + 2");
  assert.equal(view.phase, "explain");
  assert.equal(view.solvedIndependently, false);
  assert.equal(view.transcript.at(-1)!.role, "correct", "a correct answer shows only Correct");
  assert.ok(!view.transcript.some((e) => e.text.includes("Why does the h term vanish")), "with no extra commentary");

  runner.tutorReplies.push({ assessment: "Connects cancellation to the limit.", score: 4, tutor_message: "You connected the cancellation to the limit." });
  view = await tutor.explain(problemId, "After dividing by h, the leftover 3h goes to 0 as h goes to 0.");
  assert.equal(view.phase, "done", "transfer comes later, as the type's Transfer Check");
  assert.equal(view.xp, XP.solvedWithHints + XP.explanation[4]);
});

test("each question type gets one Transfer Check, listed after its last problem and opened once the type is done", async () => {
  const { tutor, runner, store, problems, assignmentId } = await setup();
  tutor.setGoal(assignmentId, { kind: "check" });
  let slots = tutor.checks(assignmentId);
  assert.deepEqual(slots.map((c) => [c.skill, c.afterPosition, c.available]), [[POWER, 3, false], [LIMIT, 4, false]], "sorted by where they fall in the homework");
  await assert.rejects(tutor.startCheck(assignmentId, POWER), /Finish problems 2 and 3 first/);

  await solve(tutor, runner, problems[1].id);
  await solve(tutor, runner, problems[2].id);
  assert.equal(tutor.checks(assignmentId)[0].available, true);
  const opened = await tutor.startCheck(assignmentId, POWER);
  assert.deepEqual([opened.kind, opened.phase, opened.hintAvailable], ["check", "transfer", false]);
  assert.match(opened.transferStatement!, /4x\^2/);
  assert.equal((await tutor.startCheck(assignmentId, POWER)).id, opened.id, "reopening resumes the same check");
  assert.ok(store.assignment(assignmentId)!.problems.every((p) => p.kind !== "check"), "a check isn't a homework problem");

  const before = store.totalXp();
  runner.tutorReplies.push(verdict("correct"));
  const passed = await tutor.transfer(opened.id, "8x + 1");
  assert.deepEqual([passed.phase, passed.transferPassed], ["done", true]);
  assert.equal(store.totalXp() - before, XP.transferSolved + XP.goal, "plus the goal it reached");
  assert.equal(tutor.assignmentView(assignmentId).goal!.status, "met");
  slots = tutor.checks(assignmentId);
  assert.deepEqual([slots[0].phase, slots[0].passed], ["done", true]);
  assert.deepEqual(tutor.summary(assignmentId).checks, { passed: 1, total: 2 });
});

test("mastery moves fully on unassisted work and partly on a solve reached with help", async () => {
  const { tutor, runner, store, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect"));
  await tutor.attempt(problemId, "wrong");
  const afterMiss = store.mastery(LIMIT);
  assert.ok(afterMiss < 0.2, "an unassisted error lowers the estimate");

  await tutor.hint(problemId);
  runner.tutorReplies.push(verdict("correct"));
  await tutor.attempt(problemId, "6x + 2");
  const afterHelp = store.mastery(LIMIT);
  assert.ok(afterHelp > afterMiss, "a solve with a hint still raises it");
  assert.ok(afterHelp < updateMastery(afterMiss, true), "but by less than an unassisted solve would");

  runner.tutorReplies.push({ assessment: "connected", score: 4, tutor_message: "ok" });
  await tutor.explain(problemId, "because");
  const { assignmentId } = store.problem(problemId)!;
  await solve(tutor, runner, store.assignment(assignmentId)!.problems[3].id);
  const beforeCheck = store.mastery(LIMIT);
  await check(tutor, runner, assignmentId, LIMIT);
  assert.ok(store.mastery(LIMIT) > beforeCheck, "a passed Transfer Check raises it in full");
  assert.ok(tutor.skills(assignmentId)[0].percent > 0);
});

test("a problem that had its own check before Transfer Checks moved into the list counts as its type's check", async () => {
  const { tutor, store, problems, assignmentId } = await setup();
  for (const p of [problems[0], problems[3]]) store.updateProblem(p.id, { state: { ...p.state, phase: "done", transferPassed: true } });
  const slot = tutor.checks(assignmentId).find((c) => c.skill === LIMIT)!;
  assert.deepEqual([slot.phase, slot.passed, slot.problemId], ["done", true, null]);
  await assert.rejects(tutor.startCheck(assignmentId, LIMIT), /already done/);
});

test("a missed Transfer Check problem is replaced with a new variant, never a repeat", async () => {
  const { tutor, runner, problems, assignmentId } = await setup();
  await solve(tutor, runner, problems[0].id);
  await solve(tutor, runner, problems[3].id);
  const view = await check(tutor, runner, assignmentId, LIMIT, "incorrect");
  assert.equal(view.phase, "transfer");
  assert.match(view.transferStatement!, /5x\^2/);
  const twinCall = runner.calls.filter((c) => c.schema === moves.TWIN_SCHEMA).at(-1)!;
  assert.match(twinCall.system, /4x\^2 \+ x/, "the earlier variant is listed as one to avoid");
  assert.equal(view.skipTransferAvailable, true);
  const skipped = tutor.skipTransfer(view.id);
  assert.deepEqual([skipped.phase, skipped.transferPassed], ["done", false]);
  assert.equal(tutor.checks(assignmentId).find((c) => c.skill === LIMIT)!.passed, false);
});

test("a finished question type comes back for review after problems of other types, within the session", async () => {
  const { tutor, runner, store, problems, assignmentId } = await setup();
  const [p1, p2, p3, p4] = problems;
  await solve(tutor, runner, p1.id);
  assert.deepEqual(tutor.reviewQueue(assignmentId), { due: [], upcoming: [{ skill: LIMIT, label: "Limit definition of the derivative", after: REVIEW_GAPS[0] }] });

  await solve(tutor, runner, p2.id);
  await solve(tutor, runner, p3.id);
  let queue = tutor.reviewQueue(assignmentId);
  assert.deepEqual(queue.due.map((d) => d.skill), [LIMIT], "due after two problems of another type");
  assert.deepEqual(queue.upcoming.map((u) => u.skill), [POWER], "power was just practiced, so its wait restarted");
  await assert.rejects(tutor.startReview(assignmentId, POWER), TutorError, "not due yet");

  const review = await tutor.startReview(assignmentId, LIMIT);
  assert.equal(review.kind, "review");
  assert.equal(review.hintAvailable, false);
  assert.equal((await tutor.startReview(assignmentId, LIMIT)).id, review.id, "reopening resumes the same review");
  runner.tutorReplies.push(verdict("correct"));
  const done = await tutor.attempt(review.id, "10x + 1");
  assert.equal(done.phase, "done");
  queue = tutor.reviewQueue(assignmentId);
  assert.deepEqual(queue.upcoming.find((u) => u.skill === LIMIT)?.after, REVIEW_GAPS[1], "a success spaces the next review further out");

  await check(tutor, runner, assignmentId, POWER);
  assert.equal(store.typeReview(assignmentId, POWER)!.step, 1, "a passed Transfer Check counts as a review of its type");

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
  await solve(tutor, runner, problems[0].id);
  await solve(tutor, runner, problems[1].id);
  assert.deepEqual(store.typeReviews(assignmentId), []);
  assert.deepEqual(tutor.reviewQueue(assignmentId), { due: [], upcoming: [] });
  assert.deepEqual(tutor.checks(assignmentId).map((c) => [c.afterPosition, c.available]), [[2, true]], "one Transfer Check, at the end");
});

test("Confidence Checks bracket the homework: one before any work, one after every problem, compared with the work", async () => {
  const { tutor, runner, store, problems, assignmentId } = await setup();
  let c = tutor.confidence(assignmentId)!;
  assert.deepEqual([c.startOpen, c.endOpen, c.lastPosition], [true, false, 4]);
  await assert.rejects(async () => tutor.rateConfidence(assignmentId, "start", { [LIMIT]: 3 }), /Rate your confidence with Power rule/, "every type needs a rating");
  await assert.rejects(async () => tutor.rateConfidence(assignmentId, "end", { [LIMIT]: 3, [POWER]: 3 }), /Finish every problem first/);

  const before = store.totalXp();
  tutor.rateConfidence(assignmentId, "start", { [LIMIT]: 1, [POWER]: 3 });
  assert.equal(store.totalXp() - before, XP.confidenceCheck);
  assert.equal(tutor.confidence(assignmentId)!.startOpen, false);
  await assert.rejects(async () => tutor.rateConfidence(assignmentId, "start", { [LIMIT]: 1, [POWER]: 3 }), /already done/);

  // Limit definition: both solved alone and its Transfer Check passed. Power rule: its Transfer Check missed.
  for (const p of problems) await solve(tutor, runner, p.id);
  await check(tutor, runner, assignmentId, LIMIT);
  const missed = await check(tutor, runner, assignmentId, POWER, "incorrect");
  tutor.skipTransfer(missed.id);

  tutor.rateConfidence(assignmentId, "end", { [LIMIT]: 2, [POWER]: 3 });
  c = tutor.confidence(assignmentId)!;
  assert.deepEqual(c.results!.map((r) => [r.label, r.start, r.end, r.evidenceText, r.call]), [
    ["Limit definition of the derivative", 1, 2, "Passed its Transfer Check", "calibrated"],
    ["Power rule", 3, 3, "Missed its Transfer Check", "overconfident"],
  ]);
  assert.deepEqual(tutor.summary(assignmentId).skillConfidence, { rose: 1, matched: 1, total: 2 });
});

test("the starting Confidence Check closes once work begins, since a late prediction isn't one", async () => {
  const { tutor, runner, problemId, assignmentId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect"));
  await tutor.attempt(problemId, "x");
  assert.equal(tutor.confidence(assignmentId)!.startOpen, false);
  await assert.rejects(async () => tutor.rateConfidence(assignmentId, "start", { [LIMIT]: 2, [POWER]: 2 }), /only for before you begin/);
});

test("confidence ratings are counted toward calibration without a note after the answer", async () => {
  const { tutor, runner, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect"));
  const certainButWrong = await tutor.attempt(problemId, "3x^2 + 3h^2", 3);
  runner.tutorReplies.push(verdict("partial"));
  await tutor.attempt(problemId, "3x^2 + 6xh + 3h^2", 2);
  runner.tutorReplies.push(verdict("correct"));
  const guessedRight = await tutor.attempt(problemId, "6x + 2", 1);
  for (const view of [certainButWrong, guessedRight]) assert.ok(!view.transcript.some((e) => e.role === "note"), "no calibration note");
  assert.deepEqual(tutor.progress().calibration, { calibrated: 1, total: 3 });
});

test("a preset goal is checked as the learner works, and pays its XP once, the moment it's reached", async () => {
  const { tutor, runner, problems, assignmentId } = await setup();
  tutor.setGoal(assignmentId, { kind: "solo" });
  let goal = tutor.assignmentView(assignmentId).goal!;
  assert.deepEqual([goal.text, goal.tracked, goal.status, goal.progress], ["Solve at least one problem without hints", true, null, "No problem solved without hints yet."]);

  await tutor.open(problems[0].id);
  runner.tutorReplies.push(verdict("correct"));
  await tutor.attempt(problems[0].id, "6x + 2");
  goal = tutor.assignmentView(assignmentId).goal!;
  assert.deepEqual([goal.status, goal.progress], ["met", null]);
  const xp = tutor.summary(assignmentId).xp;
  assert.equal(xp, XP.solvedIndependently + XP.goal);

  await solve(tutor, runner, problems[1].id);
  assert.equal(tutor.summary(assignmentId).xp - xp, XP.solvedIndependently + XP.explanation[4], "the goal pays once");
  await assert.rejects(async () => tutor.checkOwnGoal(assignmentId, true), TutorError, "a tracked goal isn't self-checked");
});

test("a goal the learner wrote is checked by the learner at wrap-up, then the summary and reflection", async () => {
  const { tutor, runner, problemId, assignmentId } = await setup();
  tutor.setGoal(assignmentId, { text: "Finish without the full solution" });
  assert.deepEqual([tutor.assignmentView(assignmentId).goal!.tracked, tutor.assignmentView(assignmentId).goal!.kind], [false, "custom"]);
  await solve(tutor, runner, problemId);

  let summary = tutor.summary(assignmentId);
  assert.deepEqual([summary.problems, summary.finished, summary.solvedIndependently, summary.checks], [4, 1, 1, { passed: 0, total: 2 }]);
  assert.equal(summary.next, "Next: finish problem 2.");
  const before = summary.xp;
  assert.equal(tutor.checkOwnGoal(assignmentId, false).goal!.status, "not_met");
  summary = tutor.checkOwnGoal(assignmentId, true);
  assert.equal(summary.goal!.status, "met");
  assert.equal(summary.xp, before + XP.goal);
  assert.equal(tutor.checkOwnGoal(assignmentId, true).xp, before + XP.goal, "only once");

  summary = tutor.reflect(assignmentId, "Expanding (x+h)^2 carefully was the key.");
  assert.equal(summary.xp, before + XP.goal + XP.reflection);
  summary = tutor.reflect(assignmentId, "Edited reflection.");
  assert.equal(summary.xp, before + XP.goal + XP.reflection, "only the first reflection earns XP");
  assert.equal(summary.reflection, "Edited reflection.");
});

test("the leak guard rewrites a reply that gives away an unreached result", async () => {
  const { tutor, runner, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(
    verdict("partial", "Almost: the answer is \\(6x+2\\)."),
    verdict("partial", "Almost. What happens to the 3h term as h goes to 0?"),
  );
  const view = await tutor.attempt(problemId, "6x + 3h + 2");
  const repair = runner.calls.at(-1)!;
  assert.match(repair.message, /revealed "6x \+ 2"/);
  assert.equal(repair.schema, REPLY_SCHEMA);
  assert.equal(view.transcript.at(-1)!.text, "Almost. What happens to the 3h term as h goes to 0?");
  assert.ok(view.transcript.some((t) => t.role === "note" && /rewritten/.test(t.text)));
});

test("a repair that still leaks falls back to a generic question", async () => {
  const { tutor, runner, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect", "It's 6x + 2."), verdict("incorrect", "Fine: 6x+2."));
  const view = await tutor.attempt(problemId, "no idea, 5x?");
  assert.equal(view.transcript.at(-1)!.text, LEAK_FALLBACK);
});

test("the full solution is shown only after every hint, and must still be explained", async () => {
  const { tutor, runner, problemId } = await setup();
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect", "Try expanding."));
  await tutor.attempt(problemId, "x^2");
  await assert.rejects(tutor.reveal(problemId), TutorError);
  for (let i = 0; i < 3; i++) await tutor.hint(problemId);
  runner.tutorReplies.push({ tutor_message: "Step 1: expand (x+h)^2..." });
  const view = await tutor.reveal(problemId);
  assert.equal(view.phase, "explain");
  assert.equal(view.solvedIndependently, false);
  assert.deepEqual(view.transcript.at(-1), { role: "tutor", text: "Step 1: expand (x+h)^2...", tag: "solution" });
  assert.ok(!view.transcript.some((e) => /Asked for the full solution/.test(e.text)), "the Solution label replaces the request line");
});

test("a missed review or Transfer Check shows its solution only when asked", async () => {
  const { tutor, runner, problems, assignmentId } = await setup();
  for (const p of problems.slice(0, 3)) await solve(tutor, runner, p.id);
  const review = await tutor.startReview(assignmentId, LIMIT);
  runner.tutorReplies.push(verdict("incorrect", "Recheck how you expanded the square."));
  let view = await tutor.attempt(review.id, "wrong");
  assert.match(runner.calls.at(-1)!.message, /without giving the fix or the answer/);
  assert.equal(view.revealAvailable, true);
  view = await tutor.reveal(review.id);
  assert.deepEqual([view.phase, view.revealAvailable, view.transcript.at(-1)!.tag], ["done", false, "solution"]);

  const missed = await check(tutor, runner, assignmentId, POWER, "incorrect");
  const lastProblem = missed.transferStatement!;
  const ended = tutor.skipTransfer(missed.id);
  assert.equal(ended.revealAvailable, true);
  await tutor.reveal(missed.id);
  assert.ok(runner.calls.at(-1)!.message.includes(lastProblem), "the solution is for the check's last new problem");
  assert.doesNotMatch(runner.calls.at(-1)!.message, /explains it back/, "a finished check has no explain-back");
});
