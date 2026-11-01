// XP rewards correct work and the behaviors that build durable learning: solving (more
// without hints), explaining, solving unassisted variants, reviewing, reaching a goal the
// learner set, and reflecting. A wrong or unfinished answer earns nothing (TA decision) but
// costs nothing either. Hints and reveals are free, and discussion questions sit outside the
// game. Penalizing help-seeking would act as punishment (M1-05) and raise the cost that pushes
// students back to answer-giving chatbots (M1-10).

import type { ProblemState, TutorEvent } from "./policy.ts";

export const XP = {
  /** A correct answer reached without hints. */
  solvedIndependently: 25,
  /** A correct answer reached after a hint. */
  solvedWithHints: 12,
  /**
   * Indexed by explain-back rubric level, adapted from SOLO: 1 no relevant idea, 2 one correct
   * idea, 3 several unconnected ideas, 4 ideas connected into a reason the method works. Any
   * explanation earns XP for answering; connected ones earn more.
   */
  explanation: [0, 5, 5, 10, 15],
  /** A Transfer Check passed. It offers no hints, so it pays the most of any single answer (TA decision). */
  transferSolved: 50,
  reviewCorrect: 15,
  /** Reaching the goal the learner set for a homework: as big as a Transfer Check. */
  goal: 50,
  reflection: 5,
  /** Each Confidence Check, at the start and the end of a homework. */
  confidenceCheck: 5,
} as const;

/** XP earned by applying `event` to `before`. */
export function xpFor(before: ProblemState, event: TutorEvent): number {
  switch (event.kind) {
    case "attempt":
      if (event.verdict !== "correct") return 0;
      if (before.kind === "review") return XP.reviewCorrect;
      return before.hintLevel === 0 ? XP.solvedIndependently : XP.solvedWithHints;
    case "transfer":
      return event.verdict === "correct" ? XP.transferSolved : 0;
    case "explanation":
      return XP.explanation[Math.max(0, Math.min(4, Math.round(event.soloLevel)))];
    case "hint":
    case "reveal":
    case "skipTransfer":
    case "discuss":
    case "finishDiscussion":
    case "skipExplanation":
      return 0;
  }
}
