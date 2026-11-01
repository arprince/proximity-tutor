// Confidence calibration: does how sure the learner felt match how their work turned out?
// Learners routinely mistake fluency for mastery (M1-08). Each answer's call is counted and shown
// as a running score and at wrap-up, without a note after the answer itself (TA decision). The
// Confidence Check notes point at a controllable strategy, never at ability (M5-06, M1-10).

import type { Verdict } from "./policy.ts";

/** 1 just guessing, 2 fairly sure, 3 certain. */
export type Confidence = 1 | 2 | 3;
export type Call = "calibrated" | "overconfident" | "underconfident";

export function judgeCall(confidence: number | undefined, verdict: Verdict): Call | null {
  if (!confidence || verdict === "no_attempt") return null;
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

export function judgeSkillCall(rating: number, evidence: Evidence): Call {
  if (rating >= 3 && evidence === "weak") return "overconfident";
  if (rating <= 1 && evidence === "strong") return "underconfident";
  return "calibrated";
}

export const SKILL_CALL_NOTES: Record<Call, string> = {
  calibrated: "Your confidence matched your work.",
  overconfident: "You felt surer than your work showed. Before trusting that feeling, try one problem cold.",
  underconfident: "You did better than you expected. Notice what worked, so you can trust it next time.",
};

export function calibrationSummary(calls: (Call | null)[]): { calibrated: number; total: number } {
  const judged = calls.filter((c) => c !== null);
  return { calibrated: judged.filter((c) => c === "calibrated").length, total: judged.length };
}
