// In-session spaced review: which question types are due, and how finished work moves their waits.

import type { AssignmentRecord, Problem, Store, TypeReviewRow } from "../store.ts";
import { checkSlots } from "./checks.ts";
import { allDone, scoredProblems } from "./problems.ts";
import { nextStep, reviewGap } from "./spacing.ts";
import type { ReviewStep } from "./spacing.ts";
import type { ReviewQueue } from "./views.ts";

/** The review of this type the learner has started but not finished. */
export function activeReview(store: Store, schedule: TypeReviewRow): Problem | null {
  const active = schedule.activeProblemId ? store.problem(schedule.activeProblemId) : null;
  return active && active.state.phase !== "done" ? active : null;
}

/** Question types due for review now, and the reviews the rest of the homework will bring. */
export function reviewQueue(store: Store, a: AssignmentRecord): ReviewQueue {
  const schedules = store.typeReviews(a.id).filter((r) => !r.retired);
  const due = schedules.flatMap((r) => {
    const inProgress = activeReview(store, r) !== null;
    return inProgress || reviewGap(r.step) - r.waited <= 0 ? [{ skill: r.skill, label: store.skillLabel(r.skill), inProgress }] : [];
  });
  return { due, upcoming: projectReviews(store, a, schedules, new Set(due.map((d) => d.skill))) };
}

interface Wait {
  step: ReviewStep;
  waited: number;
}

/**
 * The reviews still to come, so the list can show them from the start. It plays the rest of the
 * homework forward by the same rules as `finishHomework`, in list order, as the next-step button
 * leads: after each problem, any review that comes due is taken, then any Transfer Check that
 * opens, and each goes well. Waits move only as homework problems are finished, so the
 * projection ends with the last one. Each review is placed after the problem that brings it due.
 */
function projectReviews(store: Store, a: AssignmentRecord, schedules: readonly TypeReviewRow[], dueNow: ReadonlySet<string>): ReviewQueue["upcoming"] {
  if (store.assignmentSkills(a.id).length < 2) return [];
  const scored = scoredProblems(a.problems).toSorted((x, y) => x.position - y.position);
  const waits = new Map<string, Wait>(schedules.map((r) => [r.skill, { step: r.step, waited: r.waited }]));
  const passed = (skill: string): void => {
    waits.set(skill, { step: nextStep(waits.get(skill)?.step ?? 0, true), waited: 0 });
  };
  // What's due now is offered first, and so is a Transfer Check whose type is already done.
  for (const skill of dueNow) passed(skill);
  const checksLeft = new Set(checkSlots(store, a).filter((c) => c.status !== "done").map((c) => c.skill));
  const lastOfType = new Map(scored.map((p) => [p.skill, p.position]));
  for (const skill of checksLeft) {
    if (allDone(scored.filter((p) => p.skill === skill))) passed(skill);
  }

  const upcoming: ReviewQueue["upcoming"] = [];
  for (const p of scored.filter((q) => q.state.phase !== "done")) {
    for (const [skill, w] of waits) if (skill !== p.skill) waits.set(skill, { ...w, waited: w.waited + 1 });
    waits.set(p.skill, { step: waits.get(p.skill)?.step ?? 0, waited: 0 });
    for (const [skill, w] of waits) {
      if (skill === p.skill || reviewGap(w.step) - w.waited > 0) continue;
      upcoming.push({ skill, label: store.skillLabel(skill), afterPosition: p.position });
      passed(skill);
    }
    if (lastOfType.get(p.skill) === p.position && checksLeft.has(p.skill)) passed(p.skill);
  }
  return upcoming;
}

/**
 * A finished homework problem restarts its own type's review wait and moves every other type's
 * wait forward. A homework with one question type practices it on every problem, so it has no reviews.
 */
export function finishHomework(store: Store, p: Problem): void {
  if (store.assignmentSkills(p.assignmentId).length < 2) return;
  for (const r of store.typeReviews(p.assignmentId)) {
    if (!r.retired && r.skill !== p.skill) store.saveTypeReview({ ...r, waited: r.waited + 1 });
  }
  const own = store.typeReview(p.assignmentId, p.skill);
  store.saveTypeReview({
    assignmentId: p.assignmentId,
    skill: p.skill,
    sourceProblemId: p.id,
    step: own?.step ?? 0,
    waited: 0,
    activeProblemId: own?.activeProblemId ?? null,
    retired: false,
  });
}

/** After a review the gap grows or resets. A review finished after the homework was retires the type. */
export function reviewDone(store: Store, a: AssignmentRecord, review: Problem, correct: boolean): void {
  const schedule = store.typeReview(a.id, review.skill);
  if (!schedule) return;
  store.saveTypeReview({ ...schedule, step: nextStep(schedule.step, correct), waited: 0, activeProblemId: null, retired: allDone(scoredProblems(a.problems)) });
}

/** A finished Transfer Check counts as a review of its type; a check left over from before they moved finishes its homework problem. */
export function closeCheck(store: Store, check: Problem): void {
  if (check.kind === "homework") {
    store.updateProblem(check.id, { twin: null });
    return finishHomework(store, check);
  }
  // A Transfer Check keeps its last problem, so its solution can be shown on request.
  const schedule = store.typeReview(check.assignmentId, check.skill);
  if (schedule) store.saveTypeReview({ ...schedule, step: nextStep(schedule.step, check.state.transferPassed === true), waited: 0 });
}
