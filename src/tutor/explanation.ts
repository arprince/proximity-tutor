// Explaining back is graded on three separate things, so XP for taking part is never mistaken
// for XP for understanding. Taking part earns a little; it keeps the learner trying (M1-05).
// Right math earns more, and reasoning that connects the ideas into why the method works earns
// the most, because that is the understanding the explanation is there to build (M1-06).

import type { SoloLevel } from "./policy.ts";
import { CONNECTED } from "./policy.ts";

/** What the tutor found in one explanation. */
export interface ExplanationGrade {
  /** A genuine try at explaining this problem's method: not blank, off-topic, a refusal, or the answer restated. */
  engaged: boolean;
  /** The first false mathematical statement in it, or null when every statement is true. */
  error: string | null;
  /** How far the ideas go, on the SOLO-based rubric. */
  level: SoloLevel;
}

/** In order: each one builds on the one before. */
export const CRITERIA = ["engaged", "sound", "connected"] as const;
export type Criterion = (typeof CRITERIA)[number];

/**
 * Which criteria an explanation met. Sound math needs a real try with at least one correct idea
 * and no false statement; connected reasoning needs sound math whose ideas form a reason.
 */
export function criteriaMet(grade: ExplanationGrade): Record<Criterion, boolean> {
  const sound = grade.engaged && grade.error === null && grade.level >= 2;
  return { engaged: grade.engaged, sound, connected: sound && grade.level === CONNECTED };
}
