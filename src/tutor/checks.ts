// Transfer Checks as line items: one per question type, after that type's last problem.

import type { AssignmentRecord, Problem, Store } from "../store.ts";
import { allDone, scoredProblems } from "./problems.ts";
import type { CheckSlot } from "./views.ts";

export function checkSlots(store: Store, a: AssignmentRecord): CheckSlot[] {
  const scored = scoredProblems(a.problems);
  const made = store.checkProblems(a.id);
  return store.assignmentSkills(a.id).map(({ id: skill, label }): CheckSlot => {
    const ofType = scored.filter((p) => p.skill === skill);
    const base = { skill, label, afterPosition: Math.max(...ofType.map((p) => p.position)) };
    const check = made.filter((c) => c.skill === skill).at(-1);
    if (check) {
      return check.state.phase === "done"
        ? { ...base, status: "done", passed: check.state.transferPassed === true, problemId: check.id }
        : { ...base, status: "inProgress", problemId: check.id };
    }
    // A problem worked before Transfer Checks moved into the list already had its own check.
    const legacy = ofType.filter((p) => p.state.transferPassed !== null).at(-1);
    if (legacy) return { ...base, status: "done", passed: legacy.state.transferPassed === true, problemId: null };
    return { ...base, status: allDone(ofType) ? "open" : "locked" };
  }).sort((x, y) => x.afterPosition - y.afterPosition);
}

/** Transfer Checks passed, including the per-problem checks of homework started before they moved. */
export function checksPassed(store: Store, a: AssignmentRecord): number {
  const passed = (problems: Problem[]) => problems.filter((p) => p.state.transferPassed).length;
  return passed(store.checkProblems(a.id)) + passed(scoredProblems(a.problems));
}

/** Why a Transfer Check isn't open yet: "Finish problems 2 and 3 first." */
export function finishFirst(ofType: Problem[]): string {
  const open = ofType.filter((p) => p.state.phase !== "done").map((p) => p.position);
  return `Finish problem${open.length > 1 ? "s" : ""} ${listPositions(open)} first.`;
}

/** "2", "2 and 5", or "2, 5, and 7". */
function listPositions(positions: number[]): string {
  if (positions.length < 3) return positions.join(" and ");
  return `${positions.slice(0, -1).join(", ")}, and ${positions.at(-1)}`;
}
