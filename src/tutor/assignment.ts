// What the learner sees of a whole homework: its current state and its wrap-up.

import type { AssignmentEvent, AssignmentRecord, Store } from "../store.ts";
import { masteryPercent } from "./bkt.ts";
import { calibrationOf } from "./calibration.ts";
import { checkSlots, checksPassed } from "./checks.ts";
import { confidenceView, skillConfidenceChange } from "./confidence.ts";
import { CRITERIA, criteriaMet } from "./explanation.ts";
import type { Criterion } from "./explanation.ts";
import { goalView } from "./goals.ts";
import { scoredProblems } from "./problems.ts";
import { partsEarned, REFLECTION_PARTS } from "./reflection.ts";
import type { ReflectionGrade } from "./reflection.ts";
import { reviewQueue } from "./reviews.ts";
import type { AssignmentSummary, AssignmentView, CheckSlot, ConfidenceView, ReflectionView, SkillBar } from "./views.ts";
import { XP } from "./xp.ts";

/** The question types an assignment practices, with mastery as progress toward 100%. */
export function skillBars(store: Store, assignmentId: string): SkillBar[] {
  return store.assignmentSkills(assignmentId).map((s) => ({ ...s, percent: masteryPercent(store.mastery(s.id)) }));
}

export function assignmentView(store: Store, a: AssignmentRecord): AssignmentView {
  const checks = checkSlots(store, a);
  const confidence = confidenceView(store, a, checks);
  return {
    id: a.id,
    title: a.title,
    notice: a.notice,
    goal: goalView(store, a),
    skills: skillBars(store, a.id),
    reviews: reviewQueue(store, a),
    checks,
    confidence,
    problems: a.problems.map((p) => ({ id: p.id, position: p.position, kind: p.kind, statement: p.statement, skill: p.skill, phase: p.state.phase })),
    progress: itemsDone(a, checks, confidence),
    xp: { earned: store.assignmentXp(a.id), possible: xpPossible(store, a, checks, confidence) },
  };
}

/**
 * The line items of the homework list, and how many are finished: the goal (G) once one is set,
 * the Confidence Checks (a skipped starting one is finished), the problems, and the Transfer
 * Checks. Reviews are extra practice that moves as the learner works, and the wrap-up is the
 * finish line, so neither counts.
 */
function itemsDone(a: AssignmentRecord, checks: readonly CheckSlot[], confidence: ConfidenceView | null): AssignmentView["progress"] {
  const stages = confidence ? [confidence.start.status !== "open", confidence.end.status === "done"] : [];
  // Matches when the list shows G: a goal can only track scored problems.
  const goal = a.goal !== null || scoredProblems(a.problems).length > 0 ? [a.goal !== null] : [];
  const done = [...goal, ...stages, ...a.problems.map((p) => p.state.phase === "done"), ...checks.map((c) => c.status === "done")];
  return { done: done.filter(Boolean).length, total: done.length };
}

const BEST_EXPLANATION = CRITERIA.reduce((xp, c) => xp + XP.explanation[c], 0);
const BEST_REFLECTION = REFLECTION_PARTS.reduce((xp, part) => xp + XP.reflection[part], 0);

/** The grades of every reflection the tutor read, oldest first. */
export function reflectionGrades(events: readonly AssignmentEvent[]): ReflectionGrade[] {
  return events.flatMap((e) => (e.kind === "reflection" && e.review ? [e.review.grade] : []));
}

function reflectionView(store: Store, a: AssignmentRecord): ReflectionView | null {
  const latest = store.assignmentOwnEvents(a.id).flatMap((e) => (e.kind === "reflection" ? [e] : [])).at(-1);
  if (!latest) return a.reflection === null ? null : { text: a.reflection, graded: false };
  return latest.review ? { text: latest.text, graded: true, grade: latest.review.grade, feedback: latest.review.feedback } : { text: latest.text, graded: false };
}

/**
 * The most XP this homework can pay: each problem solved on the first try (or a mistake explained
 * with connected reasoning, which pays the same), every Transfer Check passed and explained, both
 * Confidence Checks, the goal if one is set, and a reflection with every part. Reviews pay only once they come
 * due, so each one opened adds its share.
 */
function xpPossible(store: Store, a: AssignmentRecord, checks: readonly CheckSlot[], confidence: ConfidenceView | null): number {
  const reviews = store.assignmentSkills(a.id).flatMap((s) => store.reviewProblems(a.id, s.id)).length;
  const possible = scoredProblems(a.problems).length * (XP.solvedIndependently + Math.max(XP.firstTry, BEST_EXPLANATION))
    + checks.length * (XP.transferSolved + BEST_EXPLANATION)
    + reviews * XP.reviewCorrect
    + (confidence ? 2 * XP.confidenceCheck : 0)
    + (a.goal ? XP.goal : 0)
    + BEST_REFLECTION;
  // Homework started before Transfer Checks moved into the list could earn one on every problem.
  return Math.max(possible, store.assignmentXp(a.id));
}

function explanationCounts(store: Store, a: AssignmentRecord): AssignmentSummary["explanations"] {
  const grades = store.assignmentEvents(a.id).flatMap((e) => (e.kind === "explanation" ? [criteriaMet(e.grade)] : []));
  const met = (c: Criterion) => grades.filter((g) => g[c]).length;
  return { sent: grades.length, engaged: met("engaged"), idea: met("idea"), steps: met("steps"), connected: met("connected"), beyond: met("beyond") };
}

export function assignmentSummary(store: Store, a: AssignmentRecord): AssignmentSummary {
  const scored = scoredProblems(a.problems);
  const checks = checkSlots(store, a);
  const reviews = store.assignmentSkills(a.id)
    .flatMap((s) => store.reviewProblems(a.id, s.id))
    .filter((p) => p.state.phase === "done");
  return {
    title: a.title,
    goal: goalView(store, a),
    reflection: reflectionView(store, a),
    reflectionParts: reflectionParts(store, a),
    problems: scored.length,
    finished: scored.filter((p) => p.state.phase === "done").length,
    solvedIndependently: scored.filter((p) => p.state.solvedIndependently).length,
    hintsUsed: scored.reduce((n, p) => n + p.state.hintLevel, 0),
    checks: { passed: checksPassed(store, a), total: checks.length },
    explanations: explanationCounts(store, a),
    skillConfidence: skillConfidenceChange(confidenceView(store, a, checks)),
    reviews: { right: reviews.filter((p) => p.state.solvedIndependently).length, total: reviews.length },
    discussions: a.problems.length - scored.length,
    calibration: calibrationOf(store.assignmentEvents(a.id)),
    xp: store.assignmentXp(a.id),
    next: feedForward(store, a, checks),
  };
}

function reflectionParts(store: Store, a: AssignmentRecord): AssignmentSummary["reflectionParts"] {
  const earned = partsEarned(reflectionGrades(store.assignmentOwnEvents(a.id)));
  return REFLECTION_PARTS.map((part) => ({ part, xp: XP.reflection[part], earned: earned[part] }));
}

function feedForward(store: Store, a: AssignmentRecord, checks: readonly CheckSlot[]): string {
  const open = a.problems.find((p) => p.state.phase !== "done");
  if (open) return `Next: finish problem ${open.position}.`;
  const check = checks.find((c) => c.status !== "done");
  if (check) return `Next: the Transfer Check on ${check.label}.`;
  const [weakest] = store.assignmentSkills(a.id).sort((x, y) => store.mastery(x.id) - store.mastery(y.id));
  if (!weakest) return "Every question is done.";
  return `Next time, start with ${weakest.label}: it's your lowest skill so far.`;
}
