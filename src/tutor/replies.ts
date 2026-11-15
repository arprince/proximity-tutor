// What a tutor reply means, read once from the model's JSON. Each prompt in moves.ts carries the
// reader for its own reply shape, so a hint is never read as a verdict.

import { isRecord, oneOf, stringOr } from "../narrow.ts";
import type { ExplanationGrade } from "./explanation.ts";
import { readSoloLevel, VERDICTS } from "./policy.ts";
import type { ReflectionGrade } from "./reflection.ts";
import type { Verdict } from "./policy.ts";

export interface MessageReply {
  tutor_message: string;
}

export interface VerdictReply extends MessageReply {
  step_verdict: Verdict;
  misconception: string | null;
}

export interface HintReply extends MessageReply {
  /** The hint's diagnosis of what the student is missing. */
  gap: string | null;
}

export interface ExplainReply extends MessageReply {
  grade: ExplanationGrade;
}

export interface ReflectReply extends MessageReply {
  grade: ReflectionGrade;
}

/** Reads a reply from its parsed JSON, falling back to the plain text when there's none. */
export type ReadReply<R extends MessageReply> = (data: unknown, text: string) => R;

/** A reply without its message isn't the JSON that was asked for, so none of its other fields count either. */
function fields(data: unknown): Record<string, unknown> {
  return isRecord(data) && typeof data.tutor_message === "string" ? data : {};
}

export const readMessage: ReadReply<MessageReply> = (data, text) => ({ tutor_message: stringOr(fields(data).tutor_message, text) });

/** A reply with no usable verdict counts as unfinished work: no credit and no penalty. */
export const readVerdict: ReadReply<VerdictReply> = (data, text) => {
  const f = fields(data);
  return { tutor_message: stringOr(f.tutor_message, text), step_verdict: oneOf(f.step_verdict, VERDICTS) ?? "partial", misconception: stringOr(f.misconception, null) };
};

export const readHint: ReadReply<HintReply> = (data, text) => {
  const f = fields(data);
  return { tutor_message: stringOr(f.tutor_message, text), gap: stringOr(f.gap, null) };
};

/** An ungraded explanation earns only for taking part: right math and connected reasoning must be found, not assumed. */
export const readExplain: ReadReply<ExplainReply> = (data, text) => {
  const f = fields(data);
  const graded = typeof f.engaged === "boolean";
  return {
    tutor_message: stringOr(f.tutor_message, text),
    grade: graded
      ? { engaged: f.engaged === true, error: stringOr(f.error, null), level: readSoloLevel(f.score) }
      : { engaged: true, error: null, level: 1 },
  };
};

/** A part of a reflection counts only if the tutor found it. */
export const readReflect: ReadReply<ReflectReply> = (data, text) => {
  const f = fields(data);
  return { tutor_message: stringOr(f.tutor_message, text), grade: { specific: f.specific === true, cause: f.cause === true, plan: f.plan === true } };
};
