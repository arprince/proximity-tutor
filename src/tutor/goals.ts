// Goal setting is the forethought phase of Zimmerman's self-regulated learning cycle (M1-08).
// The preset goals are specific and checkable, so the tutor can say the moment one is reached.
// A goal the learner writes is checked by the learner at wrap-up, the cycle's self-evaluation
// step. Reaching either earns XP: feedback on a goal the learner chose, not a reward for
// doing as told (M1-10).

import type { Problem } from "../store.ts";

export interface GoalEvidence {
  problems: Problem[];
  /** Transfer Checks passed, counting the older per-problem checks too. */
  checksPassed: number;
  /** Explanations scored 4: ideas connected into a reason the method works. */
  connectedExplanations: number;
}

export interface GoalDef {
  id: string;
  label: string;
  met: (e: GoalEvidence) => boolean;
  /** Where the learner stands while the goal is still open. */
  progress: (e: GoalEvidence) => string;
}

const scored = (e: GoalEvidence) => e.problems.filter((p) => p.kind === "homework");

export const GOALS: GoalDef[] = [
  {
    id: "finish",
    label: "Finish every problem",
    met: (e) => e.problems.every((p) => p.state.phase === "done"),
    progress: (e) => `${e.problems.filter((p) => p.state.phase === "done").length} of ${e.problems.length} problems finished.`,
  },
  {
    id: "solo",
    label: "Solve at least one problem without hints",
    met: (e) => scored(e).some((p) => p.state.solvedIndependently === true),
    progress: () => "No problem solved without hints yet.",
  },
  {
    id: "check",
    label: "Pass a Transfer Check on a new problem",
    met: (e) => e.checksPassed > 0,
    progress: () => "No Transfer Check passed yet.",
  },
  {
    id: "explain",
    label: "Explain one answer with connected reasoning",
    met: (e) => e.connectedExplanations > 0,
    progress: () => "No explanation has connected the ideas into a reason yet.",
  },
];

export function goalDef(kind: string | null): GoalDef | undefined {
  return GOALS.find((g) => g.id === kind);
}

/** Goals saved before presets were tracked carry only their text. */
export function goalKind(goal: string | null, kind: string | null): string | null {
  if (!goal) return null;
  return kind ?? GOALS.find((g) => g.label === goal)?.id ?? "custom";
}
