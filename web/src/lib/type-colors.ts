// Each question type's color, so its problems, Transfer Check, reviews, and skill bar read as one
// group. A type takes the color of its place in the homework's list of types; the tutor sorts a
// homework into at most six. The colors are `--type-1` to `--type-6` in index.css, and an element
// marked `data-type` gets its type's color as `--type`.

import type { SkillBar } from "@/lib/types";

export const TYPE_SLOTS = [1, 2, 3, 4, 5, 6] as const;
export type TypeSlot = (typeof TYPE_SLOTS)[number];

export interface QuestionType {
  slot: TypeSlot;
  label: string;
}

/** The homework's question type `skill`, with its color; null for one the homework doesn't list. */
export function questionType(skills: readonly SkillBar[], skill: string): QuestionType | null {
  const i = skills.findIndex((s) => s.id === skill);
  const slot = TYPE_SLOTS[i];
  const found = skills[i];
  return slot && found ? { slot, label: found.label } : null;
}
