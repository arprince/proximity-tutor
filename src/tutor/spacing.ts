// Spaced review inside a session. The tutor sorts each homework into question types; once a
// type is finished, it comes back as a fresh problem after a few problems of other types, and
// the gap grows after each success. Retrieval after a delay, mixed in among other kinds of
// problems, is what makes learning stick (spacing and testing effects: M1-06, M2-06, M5-04;
// interleaving as a desirable difficulty: M7-01). A miss shortens the gap again. A Transfer
// Check counts as a review of its type. Reviews come due only between homework problems, so a
// finished homework has no closing round: the Transfer Checks already close each type.

import { oneOf } from "../narrow.ts";

/** Problems of other types finished before a type comes back, by how many of its reviews went well. */
export const REVIEW_GAPS = [2, 4, 8] as const;
export const REVIEW_STEPS = [0, 1, 2] as const;
/** An index into REVIEW_GAPS. */
export type ReviewStep = (typeof REVIEW_STEPS)[number];

export const readReviewStep = (value: unknown): ReviewStep => oneOf(value, REVIEW_STEPS) ?? 0;

export function reviewGap(step: ReviewStep): number {
  return REVIEW_GAPS[step];
}

const STEP_UP: Record<ReviewStep, ReviewStep> = { 0: 1, 1: 2, 2: 2 };

/** Up a step after a correct review, back to the shortest gap after a miss. */
export function nextStep(step: ReviewStep, correct: boolean): ReviewStep {
  return correct ? STEP_UP[step] : 0;
}
