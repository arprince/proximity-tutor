// In-session spaced review: which question types are due, and how finished work moves their waits.

import type { AssignmentRecord, Problem, Store, TypeReviewRow } from "../store.ts";
import { allDone, scoredProblems } from "./problems.ts";
import { nextStep, reviewGap } from "./spacing.ts";
import type { ReviewQueue } from "./views.ts";

/** The review of this type the learner has started but not finished. */
export function activeReview(store: Store, schedule: TypeReviewRow): Problem | null {
  const active = schedule.activeProblemId ? store.problem(schedule.activeProblemId) : null;
  return active && active.state.phase !== "done" ? active : null;
}

/**
 * Question types due for review now, and the ones waiting their turn. Waits move only as
 * homework problems are finished, so once the homework is done nothing more is upcoming.
 */
export function reviewQueue(store: Store, a: AssignmentRecord): ReviewQueue {
  const finished = allDone(scoredProblems(a.problems));
  const queue: ReviewQueue = { due: [], upcoming: [] };
  for (const r of store.typeReviews(a.id)) {
    if (r.retired) continue;
    const inProgress = activeReview(store, r) !== null;
    const after = reviewGap(r.step) - r.waited;
    const label = store.skillLabel(r.skill);
    if (inProgress || after <= 0) queue.due.push({ skill: r.skill, label, inProgress });
    else if (!finished) queue.upcoming.push({ skill: r.skill, label, after });
  }
  return queue;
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
