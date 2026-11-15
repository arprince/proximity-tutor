// Bayesian Knowledge Tracing (Corbett & Anderson): one mastery probability per skill. Unassisted
// work counts in full; a correct answer reached with help counts for less, so asking for help
// still moves a skill forward a little and never costs anything (M1-05). Skills are named by
// the tutor when it reads each homework, so they match the learner's actual problems.

import type { HintsUsed, ProblemState } from "./policy.ts";

export interface BktParams {
  pInit: number;
  pLearn: number;
  pSlip: number;
  pGuess: number;
}

export const DEFAULT_BKT: BktParams = { pInit: 0.2, pLearn: 0.15, pSlip: 0.1, pGuess: 0.2 };
/** The probability at which a skill counts as mastered, shown as 100%. */
export const MASTERED = 0.95;
/** How much a correct homework answer counts once help was given, by hints used (0 = the tutor's feedback only). */
export const HELPED_WEIGHTS: Record<HintsUsed, number> = { 0: 0.6, 1: 0.5, 2: 0.4, 3: 0.3 };

/**
 * Posterior probability the skill is known after one observation, then the chance of learning on
 * this opportunity. `weight` below 1 moves only part of the way, for evidence reached with help.
 */
export function updateMastery(pKnown: number, correct: boolean, weight = 1, p: BktParams = DEFAULT_BKT): number {
  const posterior = correct
    ? (pKnown * (1 - p.pSlip)) / (pKnown * (1 - p.pSlip) + (1 - pKnown) * p.pGuess)
    : (pKnown * p.pSlip) / (pKnown * p.pSlip + (1 - pKnown) * (1 - p.pGuess));
  const full = posterior + (1 - posterior) * p.pLearn;
  return pKnown + weight * (full - pKnown);
}

/**
 * How much a homework or review answer counts. A first try with no help and every review count
 * fully. After help, a correct answer counts partly and a wrong one not at all, since a miss
 * while being helped says more about the help than the learner.
 */
export function evidenceWeight(state: ProblemState, correct: boolean): number {
  if (state.kind === "review" || (state.attempts === 0 && state.hintLevel === 0)) return 1;
  return correct ? HELPED_WEIGHTS[state.hintLevel] : 0;
}

/** Progress from a fresh start to mastered, as a whole percent; every score is an estimate. */
export function masteryPercent(pKnown: number, p: BktParams = DEFAULT_BKT): number {
  const share = (pKnown - p.pInit) / (MASTERED - p.pInit);
  return Math.round(100 * Math.min(1, Math.max(0, share)));
}

/** A stable id for a skill name, so "Power rule" from two homeworks is one skill. */
export function skillId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
