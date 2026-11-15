// Goal setting is the forethought phase of Zimmerman's self-regulated learning cycle (M1-08).
// The preset goals are specific and checkable, so the tutor can say the moment one is reached.
// A goal the learner writes is checked by the learner at wrap-up, the cycle's self-evaluation
// step. Reaching either earns XP: feedback on a goal the learner chose, not a reward for
// doing as told (M1-10).

import { oneOf } from "../narrow.ts";
import { GOAL_IDS } from "../store/records.ts";
import type { AssignmentRecord, Goal, GoalId, GoalKind, Problem, Store } from "../store.ts";
import { checksPassed } from "./checks.ts";
import { criteriaMet } from "./explanation.ts";
import { scoredProblems } from "./problems.ts";
import type { GoalView } from "./views.ts";
import { XP } from "./xp.ts";

export interface GoalEvidence {
  problems: Problem[];
  /** Transfer Checks passed, counting the older per-problem checks too. */
  checksPassed: number;
  /** Explanations whose ideas connect into a reason the method works, with right math. */
  connectedExplanations: number;
}

interface GoalDef {
  label: string;
  met: (e: GoalEvidence) => boolean;
  /** Where the learner stands while the goal is still open. */
  progress: (e: GoalEvidence) => string;
}


const GOALS: Record<GoalId, GoalDef> = {
  finish: {
    label: "Finish every problem",
    met: (e) => e.problems.every((p) => p.state.phase === "done"),
    progress: (e) => `${e.problems.filter((p) => p.state.phase === "done").length} of ${e.problems.length} problems finished.`,
  },
  solo: {
    label: "Solve at least one problem without hints",
    met: (e) => scoredProblems(e.problems).some((p) => p.state.solvedIndependently === true),
    progress: () => "No problem solved without hints yet.",
  },
  check: {
    label: "Pass a Transfer Check on a new problem",
    met: (e) => e.checksPassed > 0,
    progress: () => "No Transfer Check passed yet.",
  },
  explain: {
    label: "Explain one answer with connected reasoning",
    met: (e) => e.connectedExplanations > 0,
    progress: () => "No explanation has connected the ideas into a reason yet.",
  },
};

export const presetGoals = (): { id: GoalId; label: string }[] => GOAL_IDS.map((id) => ({ id, label: GOALS[id].label }));

export const readGoalId = (value: unknown): GoalId | null => oneOf(value, GOAL_IDS);

export const presetLabel = (id: GoalId): string => GOALS[id].label;

/** A stored goal's kind. Goals saved before presets were tracked carry only their text, and an id no longer offered is the learner's own. */
export function readGoalKind(text: string, stored: unknown): GoalKind {
  if (stored === "custom") return "custom";
  return readGoalId(stored) ?? GOAL_IDS.find((id) => GOALS[id].label === text) ?? "custom";
}

function goalEvidence(store: Store, a: AssignmentRecord): GoalEvidence {
  const connected = store.assignmentEvents(a.id).filter((e) => e.kind === "explanation" && criteriaMet(e.grade).connected).length;
  return { problems: a.problems, checksPassed: checksPassed(store, a), connectedExplanations: connected };
}

export function goalView(store: Store, a: AssignmentRecord): GoalView | null {
  const { goal } = a;
  if (!goal) return null;
  const base = { text: goal.text, xp: XP.goal };
  if (goal.kind === "custom") return { ...base, tracked: false, status: goal.status };
  if (goal.status === "met") return { ...base, tracked: true, status: "met" };
  return { ...base, tracked: true, status: "open", progress: GOALS[goal.kind].progress(goalEvidence(store, a)) };
}

/** Marks a preset goal reached, and pays its XP, the moment the evidence shows it. */
export function checkGoal(store: Store, a: AssignmentRecord): void {
  const { goal } = a;
  if (goal && goal.kind !== "custom" && goal.status !== "met" && GOALS[goal.kind].met(goalEvidence(store, a))) completeGoal(store, a, goal);
}

export function completeGoal(store: Store, a: AssignmentRecord, goal: Goal): void {
  store.setGoalStatus(a.id, "met");
  store.addAssignmentEvent(a.id, { kind: "goal", goal: goal.text }, XP.goal);
}
