// Confidence calibration: does how sure the learner felt match how their work turned out?
// Learners routinely mistake fluency for mastery (M1-08). Each answer's call is counted and shown
// as a running score and at wrap-up, without a note after the answer itself (TA decision). The
// Confidence Check notes point at a controllable strategy, never at ability (M5-06, M1-10).

import { oneOf } from "../narrow.ts";
import type { Verdict } from "./policy.ts";
import type { ProblemEvent } from "../store/records.ts";
import type { Calibration } from "./views.ts";

/** How sure a learner is of an answer (1 just guessing, 2 fairly sure, 3 certain), or how confident they feel about a question type. */
export const RATINGS = [1, 2, 3] as const;
export type Rating = (typeof RATINGS)[number];
export const readRating = (value: unknown): Rating | null => oneOf(value, RATINGS);

/** A rating for each question type, by skill id. */
export type Ratings = Record<string, Rating>;

export const CONFIDENCE_STAGES = ["start", "end"] as const;
/** The Confidence Check before any work, or the one after every problem. */
export type ConfidenceStage = (typeof CONFIDENCE_STAGES)[number];

export const CALLS = ["calibrated", "overconfident", "underconfident"] as const;
export type Call = (typeof CALLS)[number];

/** Compares an answer's confidence with its verdict. An unrated answer, or a request for help, isn't judged. */
export function judgeCall(confidence: Rating | null, verdict: Verdict): Call | null {
  if (confidence === null || verdict === "no_attempt") return null;
  // Partial work with no errors counts as right so far.
  const right = verdict === "correct" || verdict === "partial";
  if (confidence >= 3 && !right) return "overconfident";
  if (confidence <= 1 && right) return "underconfident";
  return "calibrated";
}

/**
 * Confidence Checks: the learner rates each question type before starting and after finishing,
 * 1 not confident, 2 somewhat, 3 very. The end ratings are compared with the work itself: a
 * Transfer Check's result when there is one, otherwise how many problems were solved unaided.
 */
export type Evidence = "strong" | "mixed" | "weak";

export function judgeSkillCall(rating: Rating, evidence: Evidence): Call {
  if (rating >= 3 && evidence === "weak") return "overconfident";
  if (rating <= 1 && evidence === "strong") return "underconfident";
  return "calibrated";
}

export const SKILL_CALL_NOTES: Record<Call, string> = {
  calibrated: "Your confidence matched your work.",
  overconfident: "You felt surer than your work showed. Before trusting that feeling, try one problem cold.",
  underconfident: "You did better than you expected. Notice what worked, so you can trust it next time.",
};

export function calibrationSummary(calls: readonly (Call | null)[]): Calibration {
  const judged = calls.filter((c) => c !== null);
  return { calibrated: judged.filter((c) => c === "calibrated").length, total: judged.length };
}

/** The confidence calls on a set of answers. */
export function calibrationOf(events: readonly ProblemEvent[]): Calibration {
  return calibrationSummary(events.flatMap((e) => (e.kind === "attempt" || e.kind === "transfer" ? [e.call] : [])));
}
