// The tutor service: applies policy decisions, asks the model to voice them, guards the
// replies, and records everything the learner does as evidence.

import type { AgentRunner, TurnRequest } from "../runners/types.ts";
import type { AssignmentRecord, GoalStatus, Plan, Problem, Store, TutorEventRow, Twin } from "../store.ts";
import { evidenceWeight, masteryPercent, skillId, updateMastery } from "./bkt.ts";
import { calibrationSummary, judgeCall, judgeSkillCall, SKILL_CALL_NOTES } from "./calibration.ts";
import type { Call, Evidence } from "./calibration.ts";
import { goalDef, goalKind, GOALS } from "./goals.ts";
import type { GoalEvidence } from "./goals.ts";
import { findLeak } from "./leak.ts";
import * as moves from "./moves.ts";
import { apply, HINT_WAIT_MS, hintAllowed, hintAvailable, MAX_HINT_LEVEL, MAX_TRANSFER_TRIES, revealAvailable, skipTransferAvailable } from "./policy.ts";
import type { Phase, ProblemKind, TutorEvent, Verdict } from "./policy.ts";
import { nextStep, reviewGap } from "./spacing.ts";
import { XP, xpFor } from "./xp.ts";

export const LEAK_FALLBACK = "What's your next step, and why?";

export class TutorError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

export interface TranscriptEntry {
  role: "learner" | "tutor" | "note" | "problem" | "correct";
  text: string;
  xp?: number;
  /** What a tutor reply answers: a wrong or unfinished answer, or a request for a hint. */
  tag?: "notQuite" | "hint" | "solution";
}

/** Verdicts the learner sees as "Not Quite": anything short of a finished, correct answer. */
const NOT_QUITE = new Set(["incorrect", "partial"]);

export interface ProblemView {
  id: string;
  kind: ProblemKind;
  position: number;
  statement: string;
  skill: string;
  skillLabel: string;
  phase: Phase;
  hintLevel: number;
  maxHints: number;
  hintAvailable: boolean;
  /** When attempts are still zero: the moment the stuck timer unlocks a hint anyway. */
  hintUnlocksAt: string | null;
  revealAvailable: boolean;
  solvedIndependently: boolean | null;
  transferTries: number;
  maxTransferTries: number;
  transferPassed: boolean | null;
  skipTransferAvailable: boolean;
  /** The variant currently being checked, while the transfer phase is open. */
  transferStatement: string | null;
  transcript: TranscriptEntry[];
  xp: number;
}

export interface ReviewQueue {
  due: { skill: string; label: string; inProgress: boolean }[];
  /** Types waiting their turn, with how many more finished problems until they come back. */
  upcoming: { skill: string; label: string; after: number }[];
}

export interface GoalView {
  text: string;
  kind: string;
  status: GoalStatus | null;
  /** Preset goals are checked by the tutor; a goal the learner wrote is checked by the learner. */
  tracked: boolean;
  /** Where the learner stands on an open preset goal. */
  progress: string | null;
  xp: number;
}

/** One Transfer Check line item: listed right after the last problem of its question type. */
export interface CheckSlot {
  skill: string;
  label: string;
  afterPosition: number;
  problemId: string | null;
  phase: Phase | null;
  passed: boolean | null;
  /** Open once every problem of its type is done. */
  available: boolean;
}

export type ConfidenceStage = "start" | "end";

/** How one question type's end rating compares with the work. */
export interface ConfidenceResult {
  skill: string;
  label: string;
  start: number | null;
  end: number;
  evidence: Evidence;
  evidenceText: string;
  call: Call;
  note: string;
}

/** The two Confidence Check line items: "C" before the first problem and after the last item. */
export interface ConfidenceView {
  start: Record<string, number> | null;
  end: Record<string, number> | null;
  /** A "before" rating means something only before any work, so the start check closes once work begins. */
  startOpen: boolean;
  /** The end check opens once every problem is done. */
  endOpen: boolean;
  /** The last problem, for "opens after problem N". */
  lastPosition: number;
  results: ConfidenceResult[] | null;
}

export interface AssignmentView {
  id: string;
  title: string;
  notice: string | null;
  goal: GoalView | null;
  skills: { id: string; label: string; percent: number }[];
  reviews: ReviewQueue;
  checks: CheckSlot[];
  /** Null when there are no scored question types to rate. */
  confidence: ConfidenceView | null;
  problems: { id: string; position: number; kind: ProblemKind; statement: string; skill: string; phase: Phase; solvedIndependently: boolean | null }[];
}

export interface AssignmentSummary {
  title: string;
  goal: GoalView | null;
  reflection: string | null;
  problems: number;
  finished: number;
  solvedIndependently: number;
  hintsUsed: number;
  checks: { passed: number; total: number };
  /** From the start and end Confidence Checks, when both were done. */
  skillConfidence: { rose: number; matched: number; total: number } | null;
  reviews: { right: number; total: number };
  /** Questions with no definite answer, worked through outside the game. */
  discussions: number;
  calibration: { calibrated: number; total: number };
  xp: number;
  next: string;
}

interface Reply {
  tutor_message: string;
  /** A hint's diagnosis of what the student is missing. */
  gap?: string;
  step_verdict?: Verdict;
  misconception?: string | null;
  score?: number;
}

/** Event kinds whose payload carries a confidence call. */
const JUDGED = new Set(["attempt", "transfer"]);
const MAX_TYPES = 6;

export class Tutor {
  #store: Store;
  #runner: () => AgentRunner;
  #hintWaitMs: number;

  /** `runner` is a getter so the learner can switch CLIs between turns. Tests shorten the hint wait. */
  constructor(store: Store, runner: () => AgentRunner, options: { hintWaitMs?: number } = {}) {
    this.#store = store;
    this.#runner = runner;
    this.#hintWaitMs = options.hintWaitMs ?? HINT_WAIT_MS;
  }

  async createAssignment(input: { text?: string; files?: string[] }): Promise<string> {
    const res = await this.#runner().turn(moves.extractRequest(input));
    const data = res.data as {
      looks_like_homework?: boolean;
      note?: string | null;
      title?: string;
      skills?: { id: string; label: string }[];
      problems?: { statement: string; gradable?: boolean; skill: string }[];
    } | undefined;
    if (!data?.problems?.length) {
      throw new TutorError(data?.looks_like_homework === false
        ? `This doesn't look like homework${aside(data.note)}, and it has no questions to work on. Paste the problems or upload a worksheet.`
        : "No problems were found in that homework.", 422);
    }
    // Ids are normalized from the label too, so the same skill named in two homeworks shares one mastery estimate.
    const skills = (data.skills ?? [])
      .map((s) => ({ id: skillId(s.label || s.id), label: (s.label || s.id).trim(), modelId: skillId(s.id || s.label) }))
      .filter((s) => s.id && s.label)
      .slice(0, MAX_TYPES);
    const gradable = data.problems.filter((p) => p.gradable !== false);
    if (!skills.length && gradable.length) skills.push({ id: "problems", label: "Problems", modelId: "problems" });
    const byModelId = new Map(skills.map((s) => [s.modelId, s.id]));
    const problems = data.problems.map((p) => p.gradable === false
      ? { statement: p.statement, skill: "discussion", kind: "discussion" as const }
      : { statement: p.statement, skill: byModelId.get(skillId(p.skill)) ?? skills[0].id });
    this.#store.upsertSkills(skills.map(({ id, label }) => ({ id, label })));
    return this.#store.createAssignment(data.title || "Homework", problems, notice(data.looks_like_homework, data.note ?? null, problems.length - gradable.length));
  }

  /** Prepares the private worked solution the first time a problem is opened. Discussion questions have none. */
  async open(problemId: string): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    if (!problem.plan && problem.kind !== "discussion") {
      const res = await this.#runner().turn(moves.planRequest(problem));
      const plan = res.data as Plan | undefined;
      if (!plan?.final_answer) throw new TutorError("Couldn't prepare this problem. Try opening it again.", 502);
      this.#store.updateProblem(problemId, { plan });
    }
    if (!problem.openedAt) this.#store.updateProblem(problemId, { openedAt: new Date().toISOString() });
    return this.view(problemId);
  }

  async attempt(problemId: string, text: string, confidence?: number): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    if (problem.state.phase !== "attempt") throw new TutorError("This problem isn't taking attempts right now.");
    const review = problem.kind === "review";
    const req = review ? moves.reviewEvaluateRequest(problem, text) : moves.evaluateRequest(problem, text);
    // A finished review shows the correct result, so only homework attempts are guarded.
    const reply = await this.#say(problem, req, text, { guard: !review });
    const verdict = reply.step_verdict ?? "partial";
    if (verdict !== "no_attempt") this.#observe(problem.skill, verdict === "correct", evidenceWeight(problem.state, verdict === "correct"));
    const call = judgeCall(confidence, verdict);
    this.#record(problem, { kind: "attempt", verdict }, { text, confidence, verdict, call, misconception: reply.misconception ?? null }, reply);
    if (review && verdict !== "no_attempt") this.#reviewDone(problem, verdict === "correct");
    this.#checkGoal(problem.assignmentId);
    return this.view(problemId);
  }

  async hint(problemId: string): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    if (!hintAvailable(problem.state, msSince(this.#lastAnswerAt(problem)), this.#hintWaitMs)) {
      throw new TutorError(hintAllowed(problem.state) ? "Hints open a minute after your last answer. Keep working on it a little longer." : "There's no hint for this one.");
    }
    const level = problem.state.hintLevel + 1;
    const errors = this.#store.events(problemId)
      .filter((e) => e.kind === "attempt" && typeof e.payload.misconception === "string")
      .map((e) => String(e.payload.misconception));
    const reply = await this.#say(problem, moves.hintRequest(problem, level, [...new Set(errors)]));
    // The diagnosed gap is kept as evidence of what the learner was missing.
    this.#record(problem, { kind: "hint" }, { level, gap: reply.gap ?? null }, reply);
    return this.view(problemId);
  }

  /** The solution, only when the learner clicks Show Solution. A Transfer Check shows its last new problem's. */
  async reveal(problemId: string): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    if (!revealAvailable(problem.state)) throw new TutorError(problem.kind === "homework" ? "The solution opens after the last hint." : "There's no solution to show here.");
    const subject = problem.kind === "check" && problem.twin ? { ...problem, statement: problem.twin.statement, plan: problem.twin.plan } : problem;
    const reply = await this.#say(problem, moves.revealRequest(subject, problem.kind === "homework"), "", { guard: false });
    this.#record(problem, { kind: "reveal" }, {}, reply);
    return this.view(problemId);
  }

  async explain(problemId: string, text: string): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    if (problem.state.phase !== "explain") throw new TutorError("Solve the problem before explaining it.");
    const reply = await this.#say(problem, moves.explainRequest(problem, text), text, { guard: false });
    const level = Math.max(1, Math.min(4, Math.round(reply.score ?? 1)));
    this.#record(problem, { kind: "explanation", soloLevel: level }, { text, level }, reply);
    if (this.#problem(problemId).state.phase === "done") this.#finishHomework(problemId);
    this.#checkGoal(problem.assignmentId);
    return this.view(problemId);
  }

  /** A Transfer Check answer: no hints, a fresh variant after each miss. */
  async transfer(problemId: string, text: string, confidence?: number): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    if (problem.state.phase !== "transfer" || !problem.twin) throw new TutorError("There's no transfer problem open right now.");
    const twin = problem.twin;
    const reply = await this.#say(problem, moves.transferEvaluateRequest(problem, twin, text), text, { guard: true, plan: twin.plan });
    const verdict = reply.step_verdict ?? "partial";
    if (verdict !== "no_attempt") this.#observe(problem.skill, verdict === "correct");
    const call = judgeCall(confidence, verdict);
    this.#record(problem, { kind: "transfer", verdict }, { text, confidence, verdict, call, statement: twin.statement }, reply);
    const after = this.#problem(problemId);
    if (after.state.phase === "transfer" && verdict !== "no_attempt") await this.#newTwin(problemId);
    if (after.state.phase === "done") this.#closeCheck(after);
    this.#checkGoal(problem.assignmentId);
    return this.view(problemId);
  }

  skipTransfer(problemId: string): ProblemView {
    const problem = this.#problem(problemId);
    if (!skipTransferAvailable(problem.state)) throw new TutorError("Try the transfer problem at least once first.");
    this.#store.updateProblem(problemId, { state: apply(problem.state, { kind: "skipTransfer" }) });
    this.#store.addEvent(problemId, "skipTransfer", {});
    this.#closeCheck(this.#problem(problemId));
    this.#checkGoal(problem.assignmentId);
    return this.view(problemId);
  }

  /** One Socratic turn on a question with no definite answer. Nothing is scored. */
  async discuss(problemId: string, text: string): Promise<ProblemView> {
    const problem = this.#problem(problemId);
    if (problem.state.phase !== "discuss") throw new TutorError("This isn't a discussion question.");
    const reply = await this.#say(problem, moves.discussRequest(problem, text), text, { guard: false });
    this.#record(problem, { kind: "discuss" }, { text }, reply);
    return this.view(problemId);
  }

  /** The explanation is optional: skipping it finishes the problem without its XP. */
  skipExplanation(problemId: string): ProblemView {
    const problem = this.#problem(problemId);
    if (problem.state.phase !== "explain") throw new TutorError("There's no explanation to skip right now.");
    this.#store.updateProblem(problemId, { state: apply(problem.state, { kind: "skipExplanation" }) });
    this.#store.addEvent(problemId, "skipExplanation", {});
    if (problem.kind === "homework") this.#finishHomework(problemId);
    this.#checkGoal(problem.assignmentId);
    return this.view(problemId);
  }

  finishDiscussion(problemId: string): ProblemView {
    const problem = this.#problem(problemId);
    if (problem.state.phase !== "discuss") throw new TutorError("This isn't a discussion question.");
    this.#store.updateProblem(problemId, { state: apply(problem.state, { kind: "finishDiscussion" }) });
    this.#store.addEvent(problemId, "finishDiscussion", {});
    this.#checkGoal(problem.assignmentId);
    return this.view(problemId);
  }

  /**
   * Question types due for review now, and the ones waiting their turn. Waits move only as
   * homework problems are finished, so once the homework is done nothing more is upcoming.
   */
  reviewQueue(assignmentId: string): ReviewQueue {
    const finished = scoredProblems(this.#assignment(assignmentId)).every((p) => p.state.phase === "done");
    const queue: ReviewQueue = { due: [], upcoming: [] };
    for (const r of this.#store.typeReviews(assignmentId)) {
      if (r.retired) continue;
      const active = r.activeProblemId ? this.#store.problem(r.activeProblemId) : undefined;
      const inProgress = Boolean(active && active.state.phase !== "done");
      const after = reviewGap(r.step) - r.waited;
      const label = this.#store.skillLabel(r.skill);
      if (inProgress || after <= 0) queue.due.push({ skill: r.skill, label, inProgress });
      else if (!finished) queue.upcoming.push({ skill: r.skill, label, after });
    }
    return queue;
  }

  /** One Transfer Check per question type, placed after that type's last problem in the homework. */
  checks(assignmentId: string): CheckSlot[] {
    const scored = scoredProblems(this.#assignment(assignmentId));
    const made = this.#store.checkProblems(assignmentId);
    return [...new Set(scored.map((p) => p.skill))].map((skill) => {
      const ofType = scored.filter((p) => p.skill === skill);
      const check = made.filter((c) => c.skill === skill).at(-1);
      // A problem worked before Transfer Checks moved into the list already had its own check.
      const legacy = ofType.filter((p) => p.state.transferPassed !== null).at(-1);
      return {
        skill,
        label: this.#store.skillLabel(skill),
        afterPosition: Math.max(...ofType.map((p) => p.position)),
        problemId: check?.id ?? null,
        phase: check?.state.phase ?? (legacy ? "done" : null),
        passed: check ? check.state.transferPassed : legacy?.state.transferPassed ?? null,
        available: ofType.every((p) => p.state.phase === "done"),
      };
    }).sort((a, b) => a.afterPosition - b.afterPosition);
  }

  /** Opens a question type's Transfer Check, writing its first new problem the first time. */
  async startCheck(assignmentId: string, skill: string): Promise<ProblemView> {
    const slot = this.checks(assignmentId).find((c) => c.skill === skill);
    if (!slot) throw new TutorError("There's no Transfer Check for that question type.", 404);
    if (slot.problemId) return this.view(slot.problemId);
    if (slot.phase === "done") throw new TutorError("That Transfer Check is already done.");
    const ofType = this.#assignment(assignmentId).problems.filter((p) => p.skill === skill);
    if (!slot.available) {
      const open = ofType.filter((p) => p.state.phase !== "done").map((p) => p.position);
      throw new TutorError(`Finish problem${open.length > 1 ? "s" : ""} ${listPositions(open)} first.`);
    }
    const source = ofType.at(-1)!;
    const seen = [...ofType.filter((p) => p.id !== source.id).map((p) => p.statement), ...this.#store.reviewProblems(assignmentId, skill).map((p) => p.statement)];
    const res = await this.#runner().turn(moves.twinRequest(source, seen));
    const id = this.#store.createCheckProblem(source, asTwin(res.data));
    this.#store.updateProblem(id, { openedAt: new Date().toISOString() });
    return this.view(id);
  }

  /** Opens the due review for a question type, writing a fresh problem unless one is already in progress. */
  async startReview(assignmentId: string, skill: string): Promise<ProblemView> {
    const schedule = this.#store.typeReview(assignmentId, skill);
    if (!schedule || schedule.retired) throw new TutorError("There's no review for that question type.", 404);
    const active = schedule.activeProblemId ? this.#store.problem(schedule.activeProblemId) : undefined;
    if (active && active.state.phase !== "done") return this.view(active.id);
    if (!this.reviewQueue(assignmentId).due.some((d) => d.skill === skill)) throw new TutorError("That review isn't due yet.");
    const source = this.#problem(schedule.sourceProblemId);
    const seen = [
      ...this.#assignment(assignmentId).problems.filter((p) => p.skill === skill && p.id !== source.id).map((p) => p.statement),
      ...this.#store.reviewProblems(assignmentId, skill).map((p) => p.statement),
      ...this.#pastStatements(source.id),
    ];
    const res = await this.#runner().turn(moves.twinRequest(source, seen));
    const id = this.#store.createReviewProblem(source, asTwin(res.data));
    this.#store.saveTypeReview({ ...schedule, activeProblemId: id });
    this.#store.updateProblem(id, { openedAt: new Date().toISOString() });
    return this.view(id);
  }

  /** Both Confidence Checks for a homework, and how the end ratings compare with the work. */
  confidence(assignmentId: string): ConfidenceView | null {
    const a = this.#assignment(assignmentId);
    const scored = scoredProblems(a);
    if (!scored.length) return null;
    const ratings = (stage: ConfidenceStage) => {
      const e = this.#store.assignmentOwnEvents(assignmentId).find((x) => x.kind === "confidence" && x.payload.stage === stage);
      return e ? (e.payload.ratings as Record<string, number>) : null;
    };
    const start = ratings("start");
    const end = ratings("end");
    const started = scored.some((p) => p.state.attempts > 0 || p.state.phase !== "attempt");
    const finished = scored.every((p) => p.state.phase === "done");
    const checks = this.checks(assignmentId);
    const results = end
      ? this.#store.assignmentSkills(assignmentId).map((s): ConfidenceResult => {
        const [evidence, evidenceText] = skillEvidence(scored.filter((p) => p.skill === s.id), checks.find((c) => c.skill === s.id));
        const call = judgeSkillCall(end[s.id], evidence);
        return { skill: s.id, label: s.label, start: start?.[s.id] ?? null, end: end[s.id], evidence, evidenceText, call, note: SKILL_CALL_NOTES[call] };
      })
      : null;
    return {
      start,
      end,
      startOpen: !start && !started,
      endOpen: !end && finished,
      lastPosition: Math.max(...a.problems.map((p) => p.position)),
      results,
    };
  }

  /** Saves one Confidence Check: a 1 to 3 rating for every question type in the homework. */
  rateConfidence(assignmentId: string, stage: ConfidenceStage, ratings: Record<string, unknown>): AssignmentView {
    const view = this.confidence(assignmentId);
    if (!view) throw new TutorError("This homework has no scored questions to rate.");
    if (stage === "start" && !view.startOpen) throw new TutorError(view.start ? "You've already done this Confidence Check." : "The starting Confidence Check is only for before you begin.");
    if (stage === "end" && !view.endOpen) throw new TutorError(view.end ? "You've already done this Confidence Check." : "Finish every problem first.");
    const clean: Record<string, number> = {};
    for (const s of this.#store.assignmentSkills(assignmentId)) {
      const r = Number(ratings[s.id]);
      if (![1, 2, 3].includes(r)) throw new TutorError(`Rate your confidence with ${s.label}.`, 400);
      clean[s.id] = r;
    }
    this.#store.addAssignmentEvent(assignmentId, "confidence", { stage, ratings: clean }, XP.confidenceCheck);
    return this.assignmentView(assignmentId);
  }

  setGoal(assignmentId: string, input: { kind?: string; text?: string }): void {
    this.#assignment(assignmentId);
    const preset = goalDef(input.kind ?? null);
    const text = preset?.label ?? input.text?.trim();
    if (!text) throw new TutorError("Write your goal, or pick one of the options.", 400);
    this.#store.setGoal(assignmentId, text, preset?.id ?? "custom");
    this.#checkGoal(assignmentId);
  }

  /** Self-evaluation for a goal the learner wrote: they say whether they reached it. */
  checkOwnGoal(assignmentId: string, met: boolean): AssignmentSummary {
    const a = this.#assignment(assignmentId);
    if (goalKind(a.goal, a.goalKind) !== "custom") throw new TutorError("This goal is checked for you as you work.");
    if (a.goalStatus !== "met") {
      if (met) this.#completeGoal(a);
      else this.#store.setGoalStatus(a.id, "not_met");
    }
    return this.summary(assignmentId);
  }

  /** Saves the learner's reflection; only the first one earns XP. */
  reflect(assignmentId: string, text: string): AssignmentSummary {
    const assignment = this.#assignment(assignmentId);
    if (assignment.reflection === null) this.#store.addAssignmentEvent(assignmentId, "reflection", { text }, XP.reflection);
    this.#store.setReflection(assignmentId, text);
    return this.summary(assignmentId);
  }

  assignmentView(assignmentId: string): AssignmentView {
    const a = this.#assignment(assignmentId);
    return {
      id: a.id,
      title: a.title,
      notice: a.notice,
      goal: this.#goalView(a),
      skills: this.skills(assignmentId),
      reviews: this.reviewQueue(assignmentId),
      checks: this.checks(assignmentId),
      confidence: this.confidence(assignmentId),
      problems: a.problems.map((p) => ({ id: p.id, position: p.position, kind: p.kind, statement: p.statement, skill: p.skill, phase: p.state.phase, solvedIndependently: p.state.solvedIndependently })),
    };
  }

  summary(assignmentId: string): AssignmentSummary {
    const a = this.#assignment(assignmentId);
    const calls = this.#store.assignmentEvents(assignmentId).filter((e) => JUDGED.has(e.kind)).map((e) => (e.payload.call ?? null) as Call | null);
    const scored = scoredProblems(a);
    const reviews = [...new Set(scored.map((p) => p.skill))]
      .flatMap((skill) => this.#store.reviewProblems(assignmentId, skill))
      .filter((p) => p.state.phase === "done");
    return {
      title: a.title,
      goal: this.#goalView(a),
      reflection: a.reflection,
      problems: scored.length,
      finished: scored.filter((p) => p.state.phase === "done").length,
      solvedIndependently: scored.filter((p) => p.state.solvedIndependently).length,
      hintsUsed: scored.reduce((n, p) => n + p.state.hintLevel, 0),
      checks: { passed: this.#checksPassed(a), total: this.checks(assignmentId).length },
      skillConfidence: skillConfidenceChange(this.confidence(assignmentId)),
      reviews: { right: reviews.filter((p) => p.state.solvedIndependently).length, total: reviews.length },
      discussions: a.problems.length - scored.length,
      calibration: calibrationSummary(calls),
      xp: this.#store.assignmentXp(assignmentId),
      next: this.#feedForward(a),
    };
  }

  view(problemId: string): ProblemView {
    const problem = this.#problem(problemId);
    const { state } = problem;
    const transcript: TranscriptEntry[] = this.#store.events(problemId).flatMap((e, i, events): TranscriptEntry[] => {
      const p = e.payload;
      switch (e.kind) {
        case "tutor": return [{ role: "tutor", text: String(p.text), ...replyTag(events[i - 1]) }];
        case "correct": return [{ role: "correct", text: "Correct" }];
        case "twin": return [{ role: "problem", text: String(p.statement) }];
        // Answers no longer get a calibration note; notes saved before that stay hidden.
        case "calibration": return [];
        // The hint itself carries a "Hint" label, so asking for it needs no line of its own.
        case "hint": return [];
        // The solution carries a "Solution" label, so asking for it needs no line of its own.
        case "reveal": return [];
        case "skipTransfer": return [{ role: "note", text: "Finished for now. This question type comes back in a review." }];
        case "finishDiscussion": return [{ role: "note", text: "Marked as done" }];
        case "skipExplanation": return [{ role: "note", text: "Skipped the explanation" }];
        case "leak_blocked": return [{ role: "note", text: "The tutor's draft gave too much away, so it was rewritten." }];
        default: return [{ role: "learner", text: String(p.text ?? ""), xp: e.xp || undefined }];
      }
    });
    const lastAnswer = this.#lastAnswerAt(problem);
    // With no wait there's no countdown to show.
    const unlocksAt = hintAllowed(state) && lastAnswer && this.#hintWaitMs > 0 ? new Date(Date.parse(lastAnswer) + this.#hintWaitMs).toISOString() : null;
    return {
      id: problem.id,
      kind: problem.kind,
      position: problem.position,
      statement: problem.statement,
      skill: problem.skill,
      skillLabel: problem.kind === "discussion" ? "Discussion" : this.#store.skillLabel(problem.skill),
      phase: state.phase,
      hintLevel: state.hintLevel,
      maxHints: MAX_HINT_LEVEL,
      hintAvailable: hintAvailable(state, msSince(lastAnswer), this.#hintWaitMs),
      hintUnlocksAt: unlocksAt,
      revealAvailable: revealAvailable(state),
      solvedIndependently: state.solvedIndependently,
      transferTries: state.transferTries,
      maxTransferTries: MAX_TRANSFER_TRIES,
      transferPassed: state.transferPassed,
      skipTransferAvailable: skipTransferAvailable(state),
      transferStatement: state.phase === "transfer" ? problem.twin?.statement ?? null : null,
      transcript,
      xp: this.#store.totalXp(),
    };
  }

  progress(): { xp: number; calibration: { calibrated: number; total: number } } {
    const calls = this.#store.allEvents().filter((e) => JUDGED.has(e.kind)).map((e) => (e.payload.call ?? null) as Call | null);
    return { xp: this.#store.totalXp(), calibration: calibrationSummary(calls) };
  }

  /** The question types an assignment practices, with mastery as progress toward 100%. */
  skills(assignmentId: string): { id: string; label: string; percent: number }[] {
    return this.#store.assignmentSkills(assignmentId).map((s) => ({ ...s, percent: masteryPercent(this.#store.mastery(s.id)) }));
  }

  goals(): { id: string; label: string }[] {
    return GOALS.map(({ id, label }) => ({ id, label }));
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

  #assignment(id: string): AssignmentRecord {
    const a = this.#store.assignment(id);
    if (!a) throw new TutorError("No such homework.", 404);
    return a;
  }

  /** When the hint wait last restarted: the latest genuine answer, or opening the problem. */
  #lastAnswerAt(problem: Problem): string | null {
    const answer = this.#store.events(problem.id).filter((e) => e.kind === "attempt" && e.payload.verdict !== "no_attempt").at(-1);
    return answer?.at ?? problem.openedAt;
  }

  #observe(skill: string, correct: boolean, weight = 1): void {
    if (weight > 0) this.#store.setMastery(skill, updateMastery(this.#store.mastery(skill), correct, weight));
  }

  #goalEvidence(a: AssignmentRecord): GoalEvidence {
    const connected = this.#store.assignmentEvents(a.id).filter((e) => e.kind === "explanation" && Number(e.payload.level) >= 4).length;
    return { problems: a.problems, checksPassed: this.#checksPassed(a), connectedExplanations: connected };
  }

  /** Transfer Checks passed, including the per-problem checks of homework started before they moved. */
  #checksPassed(a: AssignmentRecord): number {
    const checks = this.#store.checkProblems(a.id).filter((c) => c.state.transferPassed);
    return checks.length + scoredProblems(a).filter((p) => p.state.transferPassed).length;
  }

  #goalView(a: AssignmentRecord): GoalView | null {
    const kind = goalKind(a.goal, a.goalKind);
    if (!a.goal || !kind) return null;
    const def = goalDef(kind);
    return {
      text: a.goal,
      kind,
      status: a.goalStatus,
      tracked: Boolean(def),
      progress: def && a.goalStatus !== "met" ? def.progress(this.#goalEvidence(a)) : null,
      xp: XP.goal,
    };
  }

  /** Marks a preset goal reached, and pays its XP, the moment the evidence shows it. */
  #checkGoal(assignmentId: string): void {
    const a = this.#assignment(assignmentId);
    const def = goalDef(goalKind(a.goal, a.goalKind));
    if (def && a.goalStatus !== "met" && def.met(this.#goalEvidence(a))) this.#completeGoal(a);
  }

  #completeGoal(a: AssignmentRecord): void {
    this.#store.setGoalStatus(a.id, "met");
    this.#store.addAssignmentEvent(a.id, "goal", { goal: a.goal }, XP.goal);
  }

  /** Writes and stores a fresh transfer variant, avoiding every statement this problem has used. */
  async #newTwin(problemId: string): Promise<void> {
    const problem = this.#problem(problemId);
    const res = await this.#runner().turn(moves.twinRequest(problem, this.#pastStatements(problemId)));
    const twin = asTwin(res.data);
    this.#store.updateProblem(problemId, { twin });
    this.#store.addEvent(problemId, "twin", { statement: twin.statement });
  }

  #pastStatements(problemId: string): string[] {
    return this.#store.events(problemId).filter((e) => e.kind === "twin").map((e) => String(e.payload.statement));
  }

  /** A finished Transfer Check counts as a review of its type; a check left over from before they moved finishes its homework problem. */
  #closeCheck(check: Problem): void {
    // A Transfer Check keeps its last problem, so its solution can be shown on request.
    if (check.kind === "homework") {
      this.#store.updateProblem(check.id, { twin: null });
      return this.#finishHomework(check.id);
    }
    const schedule = this.#store.typeReview(check.assignmentId, check.skill);
    if (schedule) this.#store.saveTypeReview({ ...schedule, step: nextStep(schedule.step, check.state.transferPassed === true), waited: 0 });
  }

  /**
   * A finished homework problem restarts its own type's review wait and moves every other type's
   * wait forward. A homework with one question type practices it on every problem, so it has no reviews.
   */
  #finishHomework(problemId: string): void {
    const p = this.#problem(problemId);
    if (this.#store.assignmentSkills(p.assignmentId).length < 2) return;
    for (const r of this.#store.typeReviews(p.assignmentId)) {
      if (!r.retired && r.skill !== p.skill) this.#store.saveTypeReview({ ...r, waited: r.waited + 1 });
    }
    const own = this.#store.typeReview(p.assignmentId, p.skill);
    this.#store.saveTypeReview({
      assignmentId: p.assignmentId,
      skill: p.skill,
      sourceProblemId: p.id,
      step: own?.step ?? 0,
      waited: 0,
      activeProblemId: own?.activeProblemId ?? null,
      retired: false,
    });
  }

  /** After a review the gap grows or resets. Once the homework is finished, the closing review retires the type. */
  #reviewDone(review: Problem, correct: boolean): void {
    const schedule = this.#store.typeReview(review.assignmentId, review.skill);
    if (!schedule) return;
    const finished = scoredProblems(this.#assignment(review.assignmentId)).every((p) => p.state.phase === "done");
    this.#store.saveTypeReview({ ...schedule, step: nextStep(schedule.step, correct), waited: 0, activeProblemId: null, retired: finished });
  }

  #feedForward(a: AssignmentRecord): string {
    const open = a.problems.find((p) => p.state.phase !== "done");
    if (open) return `Next: finish problem ${open.position}.`;
    const check = this.checks(a.id).find((c) => c.phase !== "done");
    if (check) return `Next: the Transfer Check on ${check.label}.`;
    const skills = [...new Set(scoredProblems(a).map((p) => p.skill))];
    if (!skills.length) return "Every question is done.";
    const weakest = skills.sort((x, y) => this.#store.mastery(x) - this.#store.mastery(y))[0];
    return `Next time, start with ${this.#store.skillLabel(weakest)}: it's your lowest skill so far.`;
  }

  /** Runs one tutoring turn in the problem's own session, with the leak guard on by default. */
  async #say(problem: Problem, req: TurnRequest, learnerText = "", opts: { guard: boolean; plan?: Plan } = { guard: true }): Promise<Reply> {
    const runner = this.#runner();
    const res = await runner.turn(req);
    if (!problem.sessionId) {
      this.#store.updateProblem(problem.id, { sessionId: res.sessionId });
      problem.sessionId = res.sessionId;
    }
    let reply = asReply(res.data, res.text);
    const plan = opts.plan ?? problem.plan;
    // A correct reply is shown only as "Correct", so its wording can't leak anything.
    if (!opts.guard || !plan || reply.step_verdict === "correct") return reply;

    const secrets = [plan.final_answer, ...plan.steps.map((s) => s.result)];
    const known = `${this.#learnerText(problem.id)}\n${learnerText}`;
    let leaked = findLeak(reply.tutor_message, secrets, known);
    if (!leaked) return reply;
    this.#store.addEvent(problem.id, "leak_blocked", { leaked });
    const repair = await runner.turn(moves.leakRepairRequest(problem, leaked, req.schema ?? moves.MESSAGE_SCHEMA));
    const repaired = asReply(repair.data, repair.text);
    leaked = findLeak(repaired.tutor_message, secrets, known);
    // Keep the verdict from the first draft; only its wording was the problem.
    reply = { ...reply, tutor_message: leaked ? LEAK_FALLBACK : repaired.tutor_message };
    return reply;
  }

  #learnerText(problemId: string): string {
    return this.#store.events(problemId)
      .map((e) => (e.kind === "attempt" || e.kind === "explanation" || e.kind === "transfer" ? String(e.payload.text ?? "") : ""))
      .join("\n");
  }

  #record(problem: Problem, event: TutorEvent, payload: Record<string, unknown>, reply: Reply): void {
    const xp = xpFor(problem.state, event);
    this.#store.updateProblem(problem.id, { state: apply(problem.state, event) });
    this.#store.addEvent(problem.id, event.kind, payload, xp);
    // A correct answer needs no commentary: the learner sees "Correct" and moves on.
    if ("verdict" in event && event.verdict === "correct") this.#store.addEvent(problem.id, "correct", {});
    else this.#store.addEvent(problem.id, "tutor", { text: reply.tutor_message });
  }
}

/** A tutor reply is tagged by the event it answers, which is always the one just before it. */
function replyTag(prev: TutorEventRow | undefined): Pick<TranscriptEntry, "tag"> {
  if (prev?.kind === "hint") return { tag: "hint" };
  if (prev?.kind === "reveal") return { tag: "solution" };
  if ((prev?.kind === "attempt" || prev?.kind === "transfer") && NOT_QUITE.has(String(prev.payload.verdict))) return { tag: "notQuite" };
  return {};
}

/** The problems that count in the game: everything but discussion questions. */
function scoredProblems(a: AssignmentRecord): Problem[] {
  return a.problems.filter((p) => p.kind === "homework");
}

/** What the work shows about one question type: its Transfer Check first, else the share solved without hints. */
function skillEvidence(problems: Problem[], check: CheckSlot | undefined): [Evidence, string] {
  if (check?.phase === "done" && check.passed !== null) return check.passed ? ["strong", "Passed its Transfer Check"] : ["weak", "Missed its Transfer Check"];
  const alone = problems.filter((p) => p.state.solvedIndependently).length;
  if (alone * 2 >= problems.length) return ["strong", `Solved ${alone} of ${problems.length} without hints`];
  if (alone === 0) return ["weak", "Needed hints on every problem"];
  return ["mixed", `Solved ${alone} of ${problems.length} without hints`];
}

function skillConfidenceChange(view: ConfidenceView | null): AssignmentSummary["skillConfidence"] {
  if (!view?.start || !view.results) return null;
  const rose = view.results.filter((r) => r.start !== null && r.end > r.start).length;
  const matched = view.results.filter((r) => r.call === "calibrated").length;
  return { rose, matched, total: view.results.length };
}

/** "2", "2 and 5", or "2, 5, and 7". */
function listPositions(positions: number[]): string {
  if (positions.length < 3) return positions.join(" and ");
  return `${positions.slice(0, -1).join(", ")}, and ${positions.at(-1)}`;
}

/** What the learner is told when an upload wasn't plain homework. */
function notice(looksLikeHomework: boolean | undefined, note: string | null, discussions: number): string | null {
  const parts: string[] = [];
  if (looksLikeHomework === false) parts.push(`This didn't look like homework${aside(note)}, so these are the questions it asks.`);
  if (discussions === 1) parts.push("One question has no single right answer, so it isn't scored. The tutor can still help you think it through.");
  if (discussions > 1) parts.push(`${discussions} questions have no single right answer, so they aren't scored. The tutor can still help you think them through.`);
  return parts.length ? parts.join(" ") : null;
}

/** The model's note on what an upload looks like, as a parenthetical: " (it looks like an essay)". */
function aside(note: string | null | undefined): string {
  const text = note?.trim().replace(/\.$/, "");
  return text ? ` (${text.charAt(0).toLowerCase()}${text.slice(1)})` : "";
}

function asReply(data: unknown, text: string): Reply {
  if (data && typeof data === "object" && typeof (data as Reply).tutor_message === "string") return data as Reply;
  return { tutor_message: text };
}

function asTwin(data: unknown): Twin {
  const d = data as { statement?: string; final_answer?: string; steps?: Plan["steps"]; misconceptions?: string[] } | undefined;
  if (!d?.statement || !d.final_answer) throw new TutorError("Couldn't write a new problem. Try again.", 502);
  return { statement: d.statement, plan: { final_answer: d.final_answer, steps: d.steps ?? [], misconceptions: d.misconceptions ?? [] } };
}

function msSince(iso: string | null): number {
  return iso ? Date.now() - Date.parse(iso) : 0;
}
