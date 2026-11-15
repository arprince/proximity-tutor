// A reflection closes Zimmerman's self-regulated learning cycle (M1-08): the learner judges how
// the work went, names what caused it, and decides what to do next time. Each of those is graded
// apart, with its own XP, so writing anything isn't the same as reflecting (M5-05). Naming a cause
// the learner controls, like a strategy, rather than ability or luck, is the attribution that keeps
// them trying (M1-10). A revision earns the parts the first try missed (Sadler, M5-06).

export const REFLECTION_PARTS = ["specific", "cause", "plan"] as const;
export type ReflectionPart = (typeof REFLECTION_PARTS)[number];
export type ReflectionGrade = Record<ReflectionPart, boolean>;

/** The parts met by any reflection so far: a revision can only add to them. */
export function partsEarned(grades: readonly ReflectionGrade[]): ReflectionGrade {
  return {
    specific: grades.some((g) => g.specific),
    cause: grades.some((g) => g.cause),
    plan: grades.some((g) => g.plan),
  };
}
