// XP rewards correct work and the behaviors that build durable learning: solving (more
// without hints), explaining, solving unassisted variants, reviewing, reaching a goal the
// learner set, and reflecting. A wrong or unfinished answer earns nothing (TA decision) but
// costs nothing either. Hints and reveals are free, and discussion questions sit outside the
// game. Penalizing help-seeking would act as punishment (M1-05) and raise the cost that pushes
// students back to answer-giving chatbots (M1-10).

import { CRITERIA, criteriaMet } from "./explanation.ts";
import type { Criterion } from "./explanation.ts";
import { REFLECTION_PARTS } from "./reflection.ts";
import type { ReflectionGrade, ReflectionPart } from "./reflection.ts";
import type { ProblemState, TutorEvent } from "./policy.ts";

export const XP = {
  /** A correct answer reached without hints. */
  solvedIndependently: 25,
  /**
   * On top of that, for a first try with no mistakes. Only a mistake asks for an explanation, so a
   * first-try solve earns what a connected explanation would: a mistake explained well catches up
   * but never pays better, so there's nothing to gain from a wrong answer on purpose.
   */
  firstTry: 15,
  /** A correct answer reached after a hint. */
  solvedWithHints: 12,
  /**
   * An explanation earns each part it meets (see explanation.ts): a little for a real try, then
   * more for each SOLO level reached, the most for why the method works and where else it applies.
   * A blank or off-topic answer earns nothing.
   */
  explanation: { engaged: 2, idea: 2, steps: 3, connected: 4, beyond: 4 } satisfies Record<Criterion, number>,
  /** A Transfer Check passed. It offers no hints, so it pays the most of any single answer (TA decision). */
  transferSolved: 50,
  reviewCorrect: 15,
  /** Reaching the goal the learner set for a homework: as big as a Transfer Check. */
  goal: 50,
  /** Each part of a reflection (see reflection.ts), earned once per homework, on the first try or a revision. */
  reflection: { specific: 2, cause: 2, plan: 2 } satisfies Record<ReflectionPart, number>,
  /** Each Confidence Check, at the start and the end of a homework. */
  confidenceCheck: 5,
} as const;

/** XP earned by applying `event` to `before`. */
export function xpFor(before: ProblemState, event: TutorEvent): number {
  switch (event.kind) {
    case "attempt":
      if (event.verdict !== "correct") return 0;
      if (before.kind === "review") return XP.reviewCorrect;
      if (before.hintLevel > 0) return XP.solvedWithHints;
      return XP.solvedIndependently + (before.misses === 0 ? XP.firstTry : 0);
    case "transfer":
      return event.verdict === "correct" ? XP.transferSolved : 0;
    case "explanation": {
      const met = criteriaMet(event.grade);
      return CRITERIA.reduce((xp, c) => xp + (met[c] ? XP.explanation[c] : 0), 0);
    }
    case "hint":
    case "reveal":
    case "skipTransfer":
    case "discuss":
    case "finishDiscussion":
    case "skipExplanation":
      return 0;
  }
}

/** XP for the reflection parts `now` meets that no earlier reflection did. */
export function reflectionXp(before: ReflectionGrade, now: ReflectionGrade): number {
  return REFLECTION_PARTS.reduce((xp, part) => xp + (now[part] && !before[part] ? XP.reflection[part] : 0), 0);
}

export interface XpRule {
  action: string;
  xp: number;
}

export interface XpSection {
  title: string;
  rules: XpRule[];
}

/**
 * The XP table as the learner reads it, built from `XP` so the page can't show amounts the tutor
 * doesn't pay. Explaining how points are earned is part of being honest about them (M3-09).
 */
export function xpRules(): XpSection[] {
  return [
    {
      title: "Solving",
      rules: [
        { action: "Right on the first try, with no hints", xp: XP.solvedIndependently + XP.firstTry },
        { action: "Right after a mistake, with no hints", xp: XP.solvedIndependently },
        { action: "Right after a hint", xp: XP.solvedWithHints },
        { action: "Passing a Transfer Check, which has no hints", xp: XP.transferSolved },
        { action: "Getting a review right", xp: XP.reviewCorrect },
      ],
    },
    {
      title: "Explaining, after a mistake or a passed Transfer Check",
      rules: [
        { action: "A real try at explaining it", xp: XP.explanation.engaged },
        { action: "Names a key idea", xp: XP.explanation.idea },
        { action: "Explains the steps", xp: XP.explanation.steps },
        { action: "Says why the method works", xp: XP.explanation.connected },
        { action: "Says where else it applies", xp: XP.explanation.beyond },
      ],
    },
    {
      title: "Planning and looking back",
      rules: [
        { action: "Reaching your goal", xp: XP.goal },
        { action: "Each Confidence Check", xp: XP.confidenceCheck },
        { action: "A reflection that points to something specific", xp: XP.reflection.specific },
        { action: "…says what made the difference", xp: XP.reflection.cause },
        { action: "…says what you'll do next time", xp: XP.reflection.plan },
      ],
    },
  ];
}
