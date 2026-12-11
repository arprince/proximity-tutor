// The records the store hands out, and how database rows become them. Every row is read here
// into a typed record, so nothing past the store needs a cast or a fallback.

import { isRecord, oneOf, parseJson, stringOr, strings } from "../narrow.ts";
import { CALLS, CONFIDENCE_STAGES, readRating } from "../tutor/calibration.ts";
import type { Call, ConfidenceStage, Rating, Ratings } from "../tutor/calibration.ts";
import type { ExplanationGrade } from "../tutor/explanation.ts";
import { readStoredLesson } from "../tutor/lesson.ts";
import type { Lesson } from "../tutor/lesson.ts";
import type { ReflectionGrade } from "../tutor/reflection.ts";
import { HINT_LEVELS, initialState, PHASES, PROBLEM_KINDS, readSoloLevel, VERDICTS } from "../tutor/policy.ts";
import type { HintLevel, HintsUsed, HomeworkKind, ProblemKind, ProblemState, Verdict } from "../tutor/policy.ts";
import { readReviewStep } from "../tutor/spacing.ts";
import type { ReviewStep } from "../tutor/spacing.ts";

/** The tutor's private worked solution. Used to ground replies and guard leaks; never sent to the browser. */
export interface Plan {
  final_answer: string;
  steps: { description: string; result: string }[];
  misconceptions: string[];
}

/** A fresh variant of a problem, with its own private plan, for an unassisted check. */
export interface Twin {
  statement: string;
  plan: Plan;
}

/** A question type the tutor named when it read a homework. */
export interface Skill {
  id: string;
  label: string;
}

export interface NewProblem {
  statement: string;
  skill: string;
  kind: HomeworkKind;
}

export interface Problem {
  id: string;
  assignmentId: string;
  position: number;
  kind: ProblemKind;
  statement: string;
  /** A skill id from the skills table, named by the tutor when it read the homework. */
  skill: string;
  /** Null until the problem is first opened; discussion questions never get one. */
  plan: Plan | null;
  state: ProblemState;
  /** Null until the first tutoring turn. */
  sessionId: string | null;
  openedAt: string | null;
  /** A Transfer Check's latest variant. */
  twin: Twin | null;
}

/** The preset goals, in the order the page offers them; goals.ts holds what each one means. */
export const GOAL_IDS = ["finish", "solo", "check", "explain"] as const;
export type GoalId = (typeof GOAL_IDS)[number];
/** A preset goal, or "custom" for one the learner wrote. */
export type GoalKind = GoalId | "custom";

/** "open" until a goal is reached, or a learner says they didn't reach their own. */
export type GoalStatus = "open" | "met" | "not_met";

export interface Goal {
  text: string;
  kind: GoalKind;
  status: GoalStatus;
}

export interface AssignmentRecord {
  id: string;
  title: string;
  goal: Goal | null;
  reflection: string | null;
  /** Set when the upload didn't look like homework: what the tutor made of it. */
  notice: string | null;
  /** Homework and discussion problems in order; reviews and Transfer Checks are kept apart. */
  problems: Problem[];
}

/** What an answer recorded: how sure the learner said they were, the verdict, and whether the two matched. */
interface Judged {
  text: string;
  confidence: Rating | null;
  verdict: Verdict;
  call: Call | null;
}

/** Everything logged about a problem. The kind is a column; the rest is the row's JSON payload. */
export type ProblemEvent =
  | ({ kind: "attempt"; misconception: string | null } & Judged)
  /** `statement` is the variant answered; empty on checks made before it was kept. */
  | ({ kind: "transfer"; statement: string } & Judged)
  | { kind: "explanation"; text: string; grade: ExplanationGrade }
  | { kind: "discuss"; text: string }
  | { kind: "hint"; level: HintLevel; gap: string | null }
  | { kind: "reveal" | "skipExplanation" | "skipTransfer" | "finishDiscussion" }
  | { kind: "tutor"; text: string }
  /** A correct answer, shown as "Correct" with no commentary. Calibration notes are no longer written or shown. */
  | { kind: "correct" | "calibration" }
  | { kind: "twin"; statement: string }
  | { kind: "leak_blocked"; leaked: string };

export type TutorEventRow = ProblemEvent & { id: number; problemId: string; xp: number; at: string };

/** Everything logged about a whole homework. */
export type AssignmentEvent =
  | { kind: "confidence"; stage: ConfidenceStage; ratings: Ratings }
  /** `review` is the tutor's grade and note; null on a reflection saved before reflections were graded. */
  | { kind: "reflection"; text: string; review: { grade: ReflectionGrade; feedback: string } | null }
  | { kind: "goal"; goal: string };

/** One question type's spaced review within a homework. */
export interface TypeReviewRow {
  assignmentId: string;
  skill: string;
  /** The most recently finished problem of this type, which the review varies. */
  sourceProblemId: string;
  /** Reviews of this type that went well, which sets the gap before the next one. */
  step: ReviewStep;
  /** Problems of other types finished since this type was last practiced. */
  waited: number;
  activeProblemId: string | null;
  /** No more reviews: one was finished after the homework was. */
  retired: boolean;
}

export function nullable(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

/** A stored or freshly written plan. One without a final answer is no plan; malformed steps are dropped. */
export function readPlan(value: unknown): Plan | null {
  if (!isRecord(value) || typeof value.final_answer !== "string" || !value.final_answer.trim()) return null;
  const steps = Array.isArray(value.steps) ? value.steps : [];
  return {
    final_answer: value.final_answer,
    steps: steps.flatMap((s) => (isRecord(s) && typeof s.description === "string" && typeof s.result === "string" ? [{ description: s.description, result: s.result }] : [])),
    misconceptions: strings(value.misconceptions),
  };
}

/** A variant is its statement plus a plan, stored nested or as the model writes it, flat. */
export function readTwin(value: unknown): Twin | null {
  if (!isRecord(value) || typeof value.statement !== "string" || !value.statement.trim()) return null;
  const plan = readPlan(isRecord(value.plan) ? value.plan : value);
  return plan && { statement: value.statement, plan };
}

const storedJson = (value: unknown): unknown => (typeof value === "string" ? parseJson(value) : null);

/** A skills row's lesson notes, or null until the tutor writes them. */
export const toLesson = (r: Record<string, unknown> | undefined): Lesson | null => (r ? readStoredLesson(storedJson(r.lesson)) : null);
const count = (value: unknown): number => (typeof value === "number" && value >= 0 ? value : 0);
const flag = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);

/** A problem's saved state. States saved before a field existed get that field's default. */
function readState(kind: ProblemKind, value: unknown): ProblemState {
  const saved = isRecord(value) ? value : {};
  const fresh = initialState(kind);
  return {
    kind,
    phase: oneOf(saved.phase, PHASES) ?? fresh.phase,
    attempts: count(saved.attempts),
    misses: count(saved.misses),
    hintLevel: oneOf<HintsUsed>(saved.hintLevel, [0, ...HINT_LEVELS]) ?? 0,
    revealed: saved.revealed === true,
    solvedIndependently: flag(saved.solvedIndependently),
    transferTries: count(saved.transferTries),
    transferPassed: flag(saved.transferPassed),
    explainTries: count(saved.explainTries),
  };
}

export function toProblem(r: Record<string, unknown>): Problem {
  const kind = oneOf(r.kind, PROBLEM_KINDS) ?? "homework";
  return {
    id: String(r.id),
    assignmentId: String(r.assignment_id),
    position: Number(r.position),
    kind,
    statement: String(r.statement),
    skill: String(r.skill),
    plan: readPlan(storedJson(r.plan)),
    state: readState(kind, storedJson(r.state)),
    sessionId: nullable(r.session_id),
    openedAt: nullable(r.opened_at),
    twin: readTwin(storedJson(r.twin)),
  };
}

function judged(p: Record<string, unknown>): Judged {
  return {
    text: stringOr(p.text, ""),
    confidence: readRating(p.confidence),
    verdict: oneOf(p.verdict, VERDICTS) ?? "partial",
    call: oneOf(p.call, CALLS),
  };
}

/** One logged event, or null for a kind this version doesn't know. */
export function readProblemEvent(kind: string, payload: unknown): ProblemEvent | null {
  const p = isRecord(payload) ? payload : {};
  switch (kind) {
    case "attempt":
      return { kind, ...judged(p), misconception: stringOr(p.misconception, null) };
    case "transfer":
      return { kind, ...judged(p), statement: stringOr(p.statement, "") };
    case "explanation": {
      // Explanations saved before the three-part grade kept only a level; they count as a real try with sound math.
      const g = isRecord(p.grade) ? p.grade : { level: p.level };
      return { kind, text: stringOr(p.text, ""), grade: { engaged: g.engaged !== false, error: stringOr(g.error, null), level: readSoloLevel(g.level) } };
    }
    case "discuss":
    case "tutor":
      return { kind, text: stringOr(p.text, "") };
    case "hint":
      return { kind, level: oneOf(p.level, HINT_LEVELS) ?? 1, gap: stringOr(p.gap, null) };
    case "twin":
      return { kind, statement: stringOr(p.statement, "") };
    case "leak_blocked":
      return { kind, leaked: stringOr(p.leaked, "") };
    case "reveal":
    case "skipExplanation":
    case "skipTransfer":
    case "finishDiscussion":
    case "correct":
    case "calibration":
      return { kind };
    default:
      return null;
  }
}

export function toEvent(r: Record<string, unknown>): TutorEventRow[] {
  const event = readProblemEvent(String(r.kind), storedJson(r.payload));
  return event ? [{ ...event, id: Number(r.id), problemId: String(r.problem_id), xp: Number(r.xp), at: String(r.at) }] : [];
}

function readRatings(value: unknown): Ratings {
  const ratings: Ratings = {};
  if (!isRecord(value)) return ratings;
  for (const [skill, v] of Object.entries(value)) {
    const rating = readRating(v);
    if (rating !== null) ratings[skill] = rating;
  }
  return ratings;
}

export function toAssignmentEvent(r: Record<string, unknown>): AssignmentEvent[] {
  const payload = storedJson(r.payload);
  const p = isRecord(payload) ? payload : {};
  switch (r.kind) {
    case "confidence": {
      const stage = oneOf(p.stage, CONFIDENCE_STAGES);
      return stage ? [{ kind: "confidence", stage, ratings: readRatings(p.ratings) }] : [];
    }
    case "reflection": {
      const review = isRecord(p.review) && isRecord(p.review.grade) ? p.review : null;
      const grade = review && isRecord(review.grade) ? review.grade : null;
      return [{
        kind: "reflection",
        text: stringOr(p.text, ""),
        review: review && grade ? { grade: { specific: grade.specific === true, cause: grade.cause === true, plan: grade.plan === true }, feedback: stringOr(review.feedback, "") } : null,
      }];
    }
    case "goal":
      return [{ kind: "goal", goal: stringOr(p.goal, "") }];
    default:
      return [];
  }
}

export function toTypeReview(r: Record<string, unknown>): TypeReviewRow {
  return {
    assignmentId: String(r.assignment_id),
    skill: String(r.skill),
    sourceProblemId: String(r.source_problem_id),
    step: readReviewStep(r.step),
    waited: Number(r.waited),
    activeProblemId: nullable(r.active_problem_id),
    retired: Boolean(r.retired),
  };
}

export type { ConfidenceStage, Rating, Ratings };
