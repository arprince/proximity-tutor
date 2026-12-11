// Reads the model's listing of an upload into homework the store can keep, with a learner-facing
// note when the upload wasn't plain homework.

import { isRecord, stringOr } from "../narrow.ts";
import type { NewProblem, Skill } from "../store.ts";
import { skillId } from "./bkt.ts";
import { TutorError } from "./errors.ts";

const MAX_TYPES = 6;

/** The extract reply, as EXTRACT_SCHEMA asks for it. */
interface Extraction {
  looks_like_homework: boolean;
  note: string | null;
  title: string;
  skills: Skill[];
  problems: { statement: string; gradable: boolean; skill: string }[];
}

export interface Homework {
  title: string;
  skills: Skill[];
  problems: NewProblem[];
  notice: string | null;
}

const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);

/** A problem's own number, such as "3." or "12)", which models often copy: the list numbers problems itself. */
const OWN_NUMBER = /^\s*\d{1,3}[.)]\s+/;

/** Entries without their text are dropped. A missing yes/no reads as yes, the usual case. */
function readExtraction(data: unknown): Extraction {
  const d = isRecord(data) ? data : {};
  return {
    looks_like_homework: d.looks_like_homework !== false,
    note: stringOr(d.note, null),
    title: stringOr(d.title, ""),
    skills: list(d.skills).flatMap((s) => {
      const id = stringOr(s.id, "");
      const label = stringOr(s.label, "");
      return id || label ? [{ id, label }] : [];
    }),
    problems: list(d.problems).flatMap((p) => {
      const statement = typeof p.statement === "string" ? p.statement.replace(OWN_NUMBER, "").trim() : "";
      return statement ? [{ statement, gradable: p.gradable !== false, skill: stringOr(p.skill, "") }] : [];
    }),
  };
}

const FALLBACK_SKILL: Skill = { id: "problems", label: "Problems" };

export function readHomework(reply: unknown): Homework {
  const data = readExtraction(reply);
  if (!data.problems.length) {
    throw new TutorError(!data.looks_like_homework
      ? `This doesn't look like homework${aside(data.note)}, and it has no questions to work on. Paste the problems or upload a worksheet.`
      : "No problems were found in that homework.", 422);
  }
  // Ids are normalized from the label too, so the same skill named in two homeworks shares one mastery estimate.
  const named = data.skills
    .map((s) => ({ id: skillId(s.label || s.id), label: (s.label || s.id).trim(), modelId: skillId(s.id || s.label) }))
    .filter((s) => s.id && s.label)
    .slice(0, MAX_TYPES);
  const gradable = data.problems.filter((p) => p.gradable);
  const [first = { ...FALLBACK_SKILL, modelId: FALLBACK_SKILL.id }] = named;
  const skills = named.length || !gradable.length ? named : [first];
  const byModelId = new Map(skills.map((s) => [s.modelId, s.id]));
  return {
    title: data.title || "Homework",
    skills: skills.map(({ id, label }) => ({ id, label })),
    problems: data.problems.map((p): NewProblem => p.gradable
      ? { statement: p.statement, skill: byModelId.get(skillId(p.skill)) ?? first.id, kind: "homework" }
      : { statement: p.statement, skill: "discussion", kind: "discussion" }),
    notice: notice(data.looks_like_homework, data.note),
  };
}

/**
 * What the learner is told when an upload wasn't plain homework. Questions with no single right
 * answer aren't announced here (TA request, Nov 24): each says so itself, as "Not scored" in the list.
 */
function notice(looksLikeHomework: boolean, note: string | null): string | null {
  return looksLikeHomework ? null : `This didn't look like homework${aside(note)}, so these are the questions it asks.`;
}

/** The model's note on what an upload looks like, as a parenthetical: " (it looks like an essay)". */
function aside(note: string | null): string {
  const text = note?.trim().replace(/\.$/, "");
  return text ? ` (${text.charAt(0).toLowerCase()}${text.slice(1)})` : "";
}
