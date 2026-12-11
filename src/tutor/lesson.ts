// Lesson notes: a short teaching summary of one question type, which the learner can open beside
// the work. They teach and give context, never an answer: the tutor writes them without solving
// anything, and each line that states a result from this homework's private solutions is dropped
// whenever the notes are shown, so a later plan guards notes written earlier. They're written once
// per question type and kept, since a type seen in another homework is the same skill.
//
// The outline follows the course (CS6460): start from what the learner already knows (Ausubel;
// Gagné's "stimulate recall", M5-03), the reason before the rules (conceptual knowledge, SOLO's
// relational level), recognising the type by what it asks (high-road transfer, M1-08), the rules
// with when each applies, the real misconceptions with a check the learner runs themselves (PCK,
// M3-02; monitoring, M1-08), and where else the idea applies, the same words the explanation
// rubric uses. Each part is a few short lines (Cowan's four chunks, M1-06; Mayer's coherence, M3-05).
// There's no step-by-step method: planning the approach is the learner's work, and the hints scaffold it.

import { isRecord, strings } from "../narrow.ts";
import { findLeak } from "./leak.ts";

/** The parts of the notes, in the order they're shown. */
export const LESSON_PARTS = ["builds", "idea", "spot", "rules", "pitfalls", "transfer"] as const;
export type LessonPart = (typeof LESSON_PARTS)[number];

/** Each part is a few short lines. */
export type Lesson = Record<LessonPart, string[]>;

/** Raised when the outline changes, so notes kept under an older one are written again. */
const LESSON_VERSION = 2;

const lines = (value: unknown): string[] => strings(value).map((s) => s.trim()).filter(Boolean);

/** The notes in a reply; null when there's nothing to show. */
export function readLesson(data: unknown): Lesson | null {
  if (!isRecord(data)) return null;
  const lesson: Lesson = { builds: lines(data.builds), idea: lines(data.idea), spot: lines(data.spot), rules: lines(data.rules), pitfalls: lines(data.pitfalls), transfer: lines(data.transfer) };
  return LESSON_PARTS.some((part) => lesson[part].length > 0) ? lesson : null;
}

/** The notes as kept in the skills table. */
export const storedLesson = (lesson: Lesson): string => JSON.stringify({ version: LESSON_VERSION, ...lesson });

/** Kept notes, or null when there are none or they follow an older outline. */
export const readStoredLesson = (data: unknown): Lesson | null => (isRecord(data) && data.version === LESSON_VERSION ? readLesson(data) : null);

/** The parts with lines left once any line stating one of `secrets` is dropped. */
export function lessonSections(lesson: Lesson, secrets: readonly string[]): { part: LessonPart; lines: string[] }[] {
  return LESSON_PARTS.flatMap((part) => {
    const kept = lesson[part].filter((line) => findLeak(line, secrets) === null);
    return kept.length ? [{ part, lines: kept }] : [];
  });
}
