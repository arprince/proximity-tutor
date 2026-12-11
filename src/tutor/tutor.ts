// The tutor service, and the server's one way in. Each method is a move the learner makes: it
// applies the policy, asks the model to voice the result, and records the evidence. Homework-wide
// work lives in the modules beside this one, as plain functions over the store.

import { assertNever } from "../narrow.ts";
import type { AgentRunner } from "../runners/types.ts";
import { readPlan, readTwin } from "../store/records.ts";
import type { AssignmentRecord, Plan, Problem, Store, Twin } from "../store.ts";
import { assignmentSummary, assignmentView, reflectionGrades, skillBars } from "./assignment.ts";
import { evidenceWeight, updateMastery } from "./bkt.ts";
import { calibrationOf, judgeCall } from "./calibration.ts";
import type { ConfidenceStage, Rating } from "./calibration.ts";
import { checkSlots, finishFirst } from "./checks.ts";
import { confidenceView, readRatings } from "./confidence.ts";
import { TutorError } from "./errors.ts";
import { readHomework } from "./extraction.ts";
import { checkGoal, completeGoal, presetGoals, presetLabel } from "./goals.ts";
import { lessonSections, readLesson } from "./lesson.ts";
import type { Lesson } from "./lesson.ts";
import * as moves from "./moves.ts";
import type { HomeworkInput, TutorTurn } from "./moves.ts";
import { apply, HINT_WAITS, MAX_EXPLAIN_TRIES, nextHintLevel, revealAvailable, skipTransferAvailable } from "./policy.ts";
import type { HintWaits, Phase } from "./policy.ts";
import { hintSlot, problemView } from "./problem-view.ts";
import type { MessageReply } from "./replies.ts";
import { activeReview, closeCheck, finishHomework, reviewDone, reviewQueue } from "./reviews.ts";
import { record, say } from "./turn.ts";
import type { AppState, AssignmentSummary, AssignmentView, CheckSlot, ConfidenceView, GoalChoice, LessonView, ProblemView, Progress, ReviewQueue, SkillBar } from "./views.ts";
import { partsEarned } from "./reflection.ts";
import { XP, reflectionXp } from "./xp.ts";

/** Moves that need no model turn. */
type QuietMove = { kind: "skipExplanation" | "skipTransfer" | "finishDiscussion" };

export class Tutor {
  #store: Store;
  #runner: () => AgentRunner;
  #hintWaits: HintWaits;
  /** Lesson notes being written, by skill, so two requests for the same notes share one model turn. */
  #writing = new Map<string, Promise<Lesson>>();

  /** `runner` is a getter so the learner can switch CLIs between turns. Tests set short hint waits. */
  constructor(store: Store, runner: () => AgentRunner, hintWaits = HINT_WAITS) {
    this.#store = store;
    this.#runner = runner;
    this.#hintWaits = hintWaits;
  }

  async createAssignment(input: HomeworkInput): Promise<string> {
    const res = await this.#runner().turn(moves.extractRequest(input));
    const homework = readHomework(res.data);
    this.#store.upsertSkills(homework.skills);
    return this.#store.createAssignment(homework.title, homework.problems, homework.notice);
  }

  /** Prepares the private worked solution the first time a problem is opened. Discussion questions have none. */
  async open(problemId: string): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    if (!problem.plan && problem.kind !== "discussion") {
      const res = await this.#runner().turn(moves.planRequest(problem));
      const plan = readPlan(res.data);
      if (!plan) throw new TutorError("Couldn't prepare this problem. Try opening it again.", 502);
      this.#store.updateProblem(problemId, { plan });
    }
    if (!problem.openedAt) this.#store.updateProblem(problemId, { openedAt: new Date().toISOString() });
    return this.view(problemId);
  }

  async attempt(problemId: string, text: string, confidence: Rating | null): Promise<ProblemView> {
    const problem = this.#inPhase(problemId, "attempt", "This problem isn't taking attempts right now.");
    const review = problem.kind === "review";
    const turn = review ? moves.reviewEvaluateRequest(problem, text) : moves.evaluateRequest(problem, text);
    // Only homework replies go through the leak guard; a review relies on its prompt alone.
    const reply = await this.#say(problem, turn, review ? null : problem.plan, text);
    const verdict = reply.step_verdict;
    if (verdict !== "no_attempt") this.#observe(problem.skill, verdict === "correct", evidenceWeight(problem.state, verdict === "correct"));
    const call = judgeCall(confidence, verdict);
    const after = record(this.#store, problem, { kind: "attempt", text, confidence, verdict, call, misconception: reply.misconception }, reply);
    if (review && verdict !== "no_attempt") reviewDone(this.#store, this.#assignment(problem.assignmentId), problem, verdict === "correct");
    // A first-try solve has no explanation to wait for, so it finishes here.
    if (!review && after.state.phase === "done") finishHomework(this.#store, after);
    return this.#settled(after);
  }

  async hint(problemId: string): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    const level = nextHintLevel(problem.state.hintLevel);
    const slot = hintSlot(this.#store, problem, this.#hintWaits);
    if (level === null || slot.status !== "open") {
      throw new TutorError(slot.status === "waiting" ? "Hints open a minute after your last answer. Keep working on it a little longer." : "There's no hint for this one.");
    }
    const errors = this.#store.events(problemId).flatMap((e) => (e.kind === "attempt" && e.misconception !== null ? [e.misconception] : []));
    const reply = await this.#say(problem, moves.hintRequest(problem, level, [...new Set(errors)]), problem.plan, "");
    // The diagnosed gap is kept as evidence of what the learner was missing.
    record(this.#store, problem, { kind: "hint", level, gap: reply.gap }, reply);
    return this.view(problemId);
  }

  /** The solution, only when the learner clicks Show Solution. A Transfer Check shows its last new problem's. */
  async reveal(problemId: string): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    if (!revealAvailable(problem.state)) throw new TutorError(problem.kind === "homework" ? "The solution opens after the last hint." : "There's no solution to show here.");
    const subject = problem.kind === "check" && problem.twin ? { ...problem, statement: problem.twin.statement, plan: problem.twin.plan } : problem;
    const reply = await this.#say(problem, moves.revealRequest(subject, problem.kind === "homework"), null, "");
    record(this.#store, problem, { kind: "reveal" }, reply);
    return this.view(problemId);
  }

  async explain(problemId: string, text: string): Promise<ProblemView> {
    const problem = this.#inPhase(problemId, "explain", "Solve the problem before explaining it.");
    const lastTry = problem.state.explainTries + 1 >= MAX_EXPLAIN_TRIES;
    // A Transfer Check explains the new problem it just solved.
    const subject = problem.kind === "check" && problem.twin ? { ...problem, statement: problem.twin.statement, plan: problem.twin.plan } : problem;
    const reply = await this.#say(problem, moves.explainRequest(subject, text, { lastTry, transfer: problem.kind === "check" }), null, text);
    const after = record(this.#store, problem, { kind: "explanation", text, grade: reply.grade }, reply);
    if (after.kind === "homework" && after.state.phase === "done") finishHomework(this.#store, after);
    return this.#settled(after);
  }

  /** The explanation is optional: skipping it finishes the problem without its XP. */
  skipExplanation(problemId: string): ProblemView {
    const problem = this.#inPhase(problemId, "explain", "There's no explanation to skip right now.");
    const after = this.#advance(problem, { kind: "skipExplanation" });
    if (after.kind === "homework") finishHomework(this.#store, after);
    return this.#settled(after);
  }

  /** A Transfer Check answer: no hints, a fresh variant after each miss. */
  async transfer(problemId: string, text: string, confidence: Rating | null): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    if (problem.state.phase !== "transfer" || !problem.twin) throw new TutorError("There's no transfer problem open right now.");
    const twin = problem.twin;
    const reply = await this.#say(problem, moves.transferEvaluateRequest(problem, twin, text), twin.plan, text);
    const verdict = reply.step_verdict;
    if (verdict !== "no_attempt") this.#observe(problem.skill, verdict === "correct");
    const call = judgeCall(confidence, verdict);
    const after = record(this.#store, problem, { kind: "transfer", text, confidence, verdict, call, statement: twin.statement }, reply);
    if (after.state.phase === "transfer" && verdict !== "no_attempt") await this.#nextVariant(after);
    // The check is settled once it's passed (an explanation may follow) or out of tries.
    if (after.state.transferPassed !== null) closeCheck(this.#store, after);
    return this.#settled(after);
  }

  skipTransfer(problemId: string): ProblemView {
    const problem = this.#problem(problemId);
    if (!skipTransferAvailable(problem.state)) throw new TutorError("Try the transfer problem at least once first.");
    const after = this.#advance(problem, { kind: "skipTransfer" });
    closeCheck(this.#store, after);
    return this.#settled(after);
  }

  /** One Socratic turn on a question with no definite answer. Nothing is scored. */
  async discuss(problemId: string, text: string): Promise<ProblemView> {
    const problem = this.#inPhase(problemId, "discuss", "This isn't a discussion question.");
    const reply = await this.#say(problem, moves.discussRequest(problem, text), null, text);
    record(this.#store, problem, { kind: "discuss", text }, reply);
    return this.view(problemId);
  }

  finishDiscussion(problemId: string): ProblemView {
    const problem = this.#inPhase(problemId, "discuss", "This isn't a discussion question.");
    return this.#settled(this.#advance(problem, { kind: "finishDiscussion" }));
  }

  /** Opens a question type's Transfer Check, writing its first new problem the first time. */
  async startCheck(assignmentId: string, skill: string): Promise<ProblemView> {
    const a = this.#assignment(assignmentId);
    const slot = checkSlots(this.#store, a).find((c) => c.skill === skill);
    if (!slot) throw new TutorError("There's no Transfer Check for that question type.", 404);
    const ofType = a.problems.filter((p) => p.skill === skill);
    switch (slot.status) {
      case "inProgress":
        return this.view(slot.problemId);
      case "done":
        if (slot.problemId) return this.view(slot.problemId);
        throw new TutorError("That Transfer Check is already done.");
      case "locked":
        throw new TutorError(finishFirst(ofType));
      case "open":
        break;
      default:
        return assertNever(slot);
    }
    const source = ofType.at(-1);
    if (!source) throw new TutorError("There's no Transfer Check for that question type.", 404);
    const id = this.#store.createCheckProblem(source, await this.#writeVariant(source, this.#seenOfType(a, source)));
    this.#store.updateProblem(id, { openedAt: new Date().toISOString() });
    return this.view(id);
  }

  /** Opens the due review for a question type, writing a fresh problem unless one is already in progress. */
  async startReview(assignmentId: string, skill: string): Promise<ProblemView> {
    const a = this.#assignment(assignmentId);
    const schedule = this.#store.typeReview(assignmentId, skill);
    if (!schedule || schedule.retired) throw new TutorError("There's no review for that question type.", 404);
    const active = activeReview(this.#store, schedule);
    if (active) return this.view(active.id);
    if (!reviewQueue(this.#store, a).due.some((d) => d.skill === skill)) throw new TutorError("That review isn't due yet.");
    const source = this.#problem(schedule.sourceProblemId);
    const id = this.#store.createReviewProblem(source, await this.#writeVariant(source, this.#seenOfType(a, source)));
    this.#store.saveTypeReview({ ...schedule, activeProblemId: id });
    this.#store.updateProblem(id, { openedAt: new Date().toISOString() });
    return this.view(id);
  }

  /** Saves one Confidence Check. */
  rateConfidence(assignmentId: string, stage: ConfidenceStage, ratings: unknown): AssignmentView {
    const a = this.#assignment(assignmentId);
    const clean = readRatings(this.#store, a, confidenceView(this.#store, a, checkSlots(this.#store, a)), stage, ratings);
    this.#store.addAssignmentEvent(assignmentId, { kind: "confidence", stage, ratings: clean }, XP.confidenceCheck);
    return assignmentView(this.#store, a);
  }

  setGoal(assignmentId: string, choice: GoalChoice): void {
    this.#assignment(assignmentId);
    this.#store.setGoal(assignmentId, presetLabel(choice.kind), choice.kind);
    checkGoal(this.#store, this.#assignment(assignmentId));
  }

  /** Self-evaluation for a goal the learner wrote, back when they could: they say whether they reached it. */
  checkOwnGoal(assignmentId: string, met: boolean): AssignmentSummary {
    const a = this.#assignment(assignmentId);
    const { goal } = a;
    if (goal?.kind !== "custom") throw new TutorError("This goal is checked for you as you work.");
    if (goal.status !== "met") {
      if (met) completeGoal(this.#store, a, goal);
      else this.#store.setGoalStatus(a.id, "not_met");
    }
    return this.summary(assignmentId);
  }

  /** The tutor grades the reflection part by part; a revision earns the parts no earlier one met. */
  async reflect(assignmentId: string, text: string): Promise<AssignmentSummary> {
    const a = this.#assignment(assignmentId);
    const turn = moves.reflectRequest(a, assignmentSummary(this.#store, a), text);
    const res = await this.#runner().turn(turn.request);
    const reply = turn.read(res.data, res.text);
    const before = partsEarned(reflectionGrades(this.#store.assignmentOwnEvents(assignmentId)));
    const review = { grade: reply.grade, feedback: reply.tutor_message };
    this.#store.addAssignmentEvent(assignmentId, { kind: "reflection", text, review }, reflectionXp(before, reply.grade));
    this.#store.setReflection(assignmentId, text);
    return this.summary(assignmentId);
  }

  /**
   * A question type's lesson notes, written the first time they're asked for and kept. Every line
   * that states a result from this homework's private solutions of that type is left out.
   */
  async lesson(assignmentId: string, skill: string): Promise<LessonView> {
    const a = this.#assignment(assignmentId);
    const problems = a.problems.filter((p) => p.kind === "homework" && p.skill === skill);
    if (!problems.length) throw new TutorError("This homework has no problems of that type.", 404);
    const label = this.#store.skillLabel(skill);
    const lesson = this.#store.lesson(skill) ?? (await this.#writeLesson(skill, label, problems.map((p) => p.statement)));
    const solved = [...problems, ...this.#store.checkProblems(assignmentId).filter((p) => p.skill === skill), ...this.#store.reviewProblems(assignmentId, skill)];
    const plans = solved.flatMap((p) => [p.plan, p.twin && p.twin.plan]).flatMap((plan) => (plan ? [plan.final_answer, ...plan.steps.map((s) => s.result)] : []));
    return { skill, label, sections: lessonSections(lesson, plans) };
  }

  #writeLesson(skill: string, label: string, statements: string[]): Promise<Lesson> {
    const writing = this.#writing.get(skill);
    if (writing) return writing;
    const work = (async () => {
      const res = await this.#runner().turn(moves.lessonRequest(label, statements));
      const lesson = readLesson(res.data);
      if (!lesson) throw new TutorError("Couldn't write the notes for this question type. Try again.", 502);
      this.#store.setLesson(skill, label, lesson);
      return lesson;
    })().finally(() => this.#writing.delete(skill));
    this.#writing.set(skill, work);
    return work;
  }

  view(problemId: string): ProblemView {
    return problemView(this.#store, this.#problem(problemId), this.#hintWaits);
  }

  assignmentView(assignmentId: string): AssignmentView {
    return assignmentView(this.#store, this.#assignment(assignmentId));
  }

  summary(assignmentId: string): AssignmentSummary {
    return assignmentSummary(this.#store, this.#assignment(assignmentId));
  }

  reviewQueue(assignmentId: string): ReviewQueue {
    return reviewQueue(this.#store, this.#assignment(assignmentId));
  }

  checks(assignmentId: string): CheckSlot[] {
    return checkSlots(this.#store, this.#assignment(assignmentId));
  }

  confidence(assignmentId: string): ConfidenceView | null {
    const a = this.#assignment(assignmentId);
    return confidenceView(this.#store, a, checkSlots(this.#store, a));
  }

  skills(assignmentId: string): SkillBar[] {
    return skillBars(this.#store, assignmentId);
  }

  progress(): Progress {
    return { xp: this.#store.totalXp(), calibration: calibrationOf(this.#store.allEvents()) };
  }

  goals(): AppState["goals"] {
    return presetGoals();
  }

  /** Restart session: clears all homework and progress. */
  reset(): void {
    this.#store.reset();
  }

  #problem(id: string): Problem {
    const problem = this.#store.problem(id);
    if (!problem) throw new TutorError("No such problem.", 404);
    return problem;
  }

  #inPhase(id: string, phase: Phase, message: string): Problem {
    const problem = this.#problem(id);
    if (problem.state.phase !== phase) throw new TutorError(message);
    return problem;
  }

  #assignment(id: string): AssignmentRecord {
    const a = this.#store.assignment(id);
    if (!a) throw new TutorError("No such homework.", 404);
    return a;
  }

  #say<R extends MessageReply>(problem: Problem, turn: TutorTurn<R>, guard: Plan | null, learnerText: string): Promise<R> {
    return say(this.#store, this.#runner(), problem, turn, guard, learnerText);
  }

  /** A move that needs no model turn. Returns the problem as it is now. */
  #advance(problem: Problem, event: QuietMove): Problem {
    const state = apply(problem.state, event);
    this.#store.updateProblem(problem.id, { state });
    this.#store.addEvent(problem.id, event);
    return { ...problem, state };
  }

  /** Finished work can reach a goal, so every move that finishes something ends here. */
  #settled(problem: Problem): ProblemView {
    checkGoal(this.#store, this.#assignment(problem.assignmentId));
    return this.view(problem.id);
  }

  #observe(skill: string, correct: boolean, weight = 1): void {
    if (weight > 0) this.#store.setMastery(skill, updateMastery(this.#store.mastery(skill), correct, weight));
  }

  #pastVariants(problemId: string): string[] {
    return this.#store.events(problemId).flatMap((e) => (e.kind === "twin" ? [e.statement] : []));
  }

  /** Everything of this type the learner has already seen, so a new problem doesn't repeat it. */
  #seenOfType(a: AssignmentRecord, source: Problem): string[] {
    return [
      ...a.problems.filter((p) => p.skill === source.skill && p.id !== source.id).map((p) => p.statement),
      ...this.#store.reviewProblems(a.id, source.skill).map((p) => p.statement),
      ...this.#pastVariants(source.id),
    ];
  }

  async #writeVariant(source: Problem, avoid: string[]): Promise<Twin> {
    const res = await this.#runner().turn(moves.twinRequest(source, avoid));
    const twin = readTwin(res.data);
    if (!twin) throw new TutorError("Couldn't write a new problem. Try again.", 502);
    return twin;
  }

  /** Replaces a missed Transfer Check problem, avoiding every statement this check has used. */
  async #nextVariant(problem: Problem): Promise<void> {
    const twin = await this.#writeVariant(problem, this.#pastVariants(problem.id));
    this.#store.updateProblem(problem.id, { twin });
    this.#store.addEvent(problem.id, { kind: "twin", statement: twin.statement });
  }
}
