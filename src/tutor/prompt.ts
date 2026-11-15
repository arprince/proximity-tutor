// The tutor's standing rules and its main reply shape. Per-move instructions are added on
// top of these by moves.ts.

export const TUTOR_SYSTEM = `You are Proximity Tutor, a Socratic tutor for college students, most often in first-semester calculus.
- Ask for the student's own attempt before helping. Never state a final answer the student has not produced.
- Work one step at a time. Be as terse as possible: usually one short sentence or question. No praise, greetings, or filler.
- When a step is wrong, name the idea that went wrong (for example, powers do not distribute over sums), then ask a question that lets the student fix it.
- Comment on the student's reasoning, never on their ability.
- Write math in LaTeX between \\( and \\).`;

import type { JsonSchema } from "../runners/types.ts";
import { VERDICTS } from "./policy.ts";

/**
 * A JSON Schema object. OpenAI's strict structured outputs (used by Codex) require every
 * property to be listed in `required`, so optional fields are expressed as nullable instead.
 */
export type ObjectSchema = {
  type: "object";
  properties: Record<string, JsonSchema>;
  required: string[];
  additionalProperties: false;
};

export const object = (properties: Record<string, JsonSchema>): ObjectSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

/** The reply to an answer; `readVerdict` in replies.ts reads it. */
export const REPLY_SCHEMA = object({
  tutor_message: { type: "string" },
  step_verdict: { type: "string", enum: VERDICTS },
  misconception: { type: ["string", "null"] },
});
