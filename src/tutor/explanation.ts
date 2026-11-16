// Explaining back is scored on SOLO (M5-03). Taking part earns a little on its own, so XP for
// participation is never mistaken for XP for understanding (M5-05), and it keeps the learner
// trying (M1-05). Each part after that is one SOLO level, earned by reaching it: a key idea
// (unistructural), the steps (multistructural), why the method works (relational), and where else
// it applies (extended abstract, where transfer starts: M1-08). Only correct ideas count toward a
// level, so a wrong idea lowers the score while a slip of notation doesn't.

import type { SoloLevel } from "./policy.ts";

/** What the tutor found in one explanation. */
export interface ExplanationGrade {
  /** A genuine try at explaining this problem's method: not blank, off-topic, a refusal, or the answer restated. */
  engaged: boolean;
  /** The first false claim that affects the reasoning, or null; named in the note, but levels decide the XP. */
  error: string | null;
  /** The SOLO level the explanation reaches. */
  level: SoloLevel;
}

export const CRITERIA = ["engaged", "idea", "steps", "connected", "beyond"] as const;
export type Criterion = (typeof CRITERIA)[number];

/** The SOLO level each understanding part stands for. */
const LEVEL_OF: Record<Exclude<Criterion, "engaged">, SoloLevel> = { idea: 2, steps: 3, connected: 4, beyond: 5 };

/** Which parts an explanation met: a real try, then each SOLO level it reaches. */
export function criteriaMet(grade: ExplanationGrade): Record<Criterion, boolean> {
  const { engaged, level } = grade;
  const reaches = (part: Exclude<Criterion, "engaged">): boolean => engaged && level >= LEVEL_OF[part];
  return { engaged, idea: reaches("idea"), steps: reaches("steps"), connected: reaches("connected"), beyond: reaches("beyond") };
}
