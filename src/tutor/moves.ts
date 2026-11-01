// Turns each tutoring move the policy allows into one model request. The policy decides
// what happens; these prompts only tell the model how to voice it.

import type { TurnRequest } from "../runners/types.ts";
import type { Plan, Problem, Twin } from "../store.ts";
import { REPLY_SCHEMA, TUTOR_SYSTEM } from "./prompt.ts";

const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export const EXTRACT_SCHEMA = object({
  looks_like_homework: { type: "boolean", description: "True for a set of questions or problems to answer, usually numbered." },
  note: { type: ["string", "null"], description: "If it isn't homework, what it looks like instead, in one short sentence; otherwise null." },
  title: { type: "string" },
  skills: { type: "array", items: object({ id: { type: "string" }, label: { type: "string" } }) },
  problems: {
    type: "array",
    items: object({
      statement: { type: "string" },
      gradable: { type: "boolean", description: "True only if the question has a definite correct answer that can be checked." },
      skill: { type: "string", description: "The id of the question type this problem belongs to." },
    }),
  },
});

export const PLAN_SCHEMA = object({
  final_answer: { type: "string" },
  steps: { type: "array", items: object({ description: { type: "string" }, result: { type: "string" } }) },
  misconceptions: { type: "array", items: { type: "string" } },
});

export const TWIN_SCHEMA = object({
  statement: { type: "string" },
  final_answer: { type: "string" },
  steps: { type: "array", items: object({ description: { type: "string" }, result: { type: "string" } }) },
  misconceptions: { type: "array", items: { type: "string" } },
});

export const MESSAGE_SCHEMA = object({ tutor_message: { type: "string" } });

// The assessment comes first so the model reasons before it commits to a score; with the
// score first, Opus once praised an explanation while scoring it 1.
export const EXPLAIN_SCHEMA = object({
  assessment: { type: "string", description: "One sentence: which correct ideas the explanation contains, and whether they are connected into a reason." },
  score: { type: "integer", enum: [1, 2, 3, 4], description: "Rubric score that matches the assessment." },
  tutor_message: { type: "string" },
});

export function extractRequest(input: { text?: string; files?: string[] }): TurnRequest {
  const ask = `First decide whether this is homework: a set of questions or problems to answer, usually numbered. If it isn't (for example an article, notes, or an essay), set looks_like_homework to false and say in note what it looks like; still list any questions it asks.
List every question or problem, in order, one entry per problem. Keep each statement complete, including any given functions and values, and write its math in LaTeX between \\( and \\).
Set gradable to true only if the question has a definite correct answer that can be checked, such as a computation, a derivation, or a fact. Set it to false for opinion, interpretation, or open-ended writing questions, such as "What is your opinion of The Catcher in the Rye?".
Group the gradable problems into question types: kinds of problem solved the same way, as short labels a student would recognize (for example "Power rule" or "u-substitution"), each with a short lowercase id. Use as few types as fit, at most 6; if every problem is solved the same way, use one. Tag each problem with its type's id. Also give the homework a short title.`;
  return {
    system: "You read homework and list its questions exactly as written. Do not answer them.",
    message: input.text ? `${ask}\n\nHomework:\n${input.text}` : ask,
    files: input.files,
    schema: EXTRACT_SCHEMA,
  };
}

export function planRequest(problem: Problem): TurnRequest {
  return {
    system: `You are preparing to tutor a student. Solve the problem completely and correctly.
- steps: the sequence a student would follow, each with its concrete result in plain math notation (for example 3x^2 + 6xh + 3h^2).
- final_answer: the final result alone.
- misconceptions: the errors students most often make on this problem.`,
    message: problem.statement,
    schema: PLAN_SCHEMA,
  };
}

export function evaluateRequest(problem: Problem, attempt: string): TurnRequest {
  return tutorRequest(problem, `The student submitted the work below. Set step_verdict to:
- "correct" only if they reached the final answer with valid reasoning;
- "partial" if everything so far is right but unfinished;
- "incorrect" if any step is wrong;
- "no_attempt" if they asked for help or for the answer without trying.
Set misconception to the idea behind an error, or null. In tutor_message: if correct, write only "Correct."; otherwise ask one short question that guides their next step.`,
    `Student's work:\n${attempt}`, REPLY_SCHEMA);
}

// The diagnosis comes first, so the hint is written for the gap the model named.
export const HINT_SCHEMA = object({
  gap: { type: "string", description: "One sentence: the specific knowledge the student's work shows they are missing." },
  tutor_message: { type: "string" },
});

/** Each level fills the same gap a little more fully. */
export const HINT_GUIDANCE: Record<number, string> = {
  1: "Name the missing idea in plain words, in one short sentence, without saying how to use it here.",
  2: "State the rule or fact that fills the gap and where in this problem it applies, in one or two short sentences, without doing the step.",
  3: "Show the missing idea on a much simpler example with different numbers, in two or three short lines, then tell the student to use it on their problem.",
};

/**
 * Hints target what the student lacks rather than walking them to the answer, and they never ask
 * questions (TA decisions): a hint is help the student asked for, not another thing to answer.
 */
const HINT_RULES = "Keep it simple: one idea, plain words. Don't do the student's next step, don't state any result from your private solution, and don't ask any questions.";

export function hintRequest(problem: Problem, level: number, errors: string[] = []): TurnRequest {
  const noted = errors.length ? `\nErrors already noted in their work: ${errors.join("; ")}` : "";
  return tutorRequest(problem, `Hint ${level} of 3. First, in gap, work out the specific knowledge the student's work shows they are missing: a rule, a definition, a skipped step, or a misconception. If they haven't written anything yet, the gap is how to start. Then write a hint that supplies only that piece. ${HINT_GUIDANCE[level]} ${HINT_RULES}${noted}`,
    "The student asked for a hint.", HINT_SCHEMA);
}

/**
 * The full solution, only ever sent when the student clicks Show Solution. It teaches through a
 * fixed, compact layout: each step's math with its reason, the usual mistake, and the key idea.
 */
export function revealRequest(problem: Pick<Problem, "statement" | "plan" | "sessionId">, explainNext = true): TurnRequest {
  return tutorRequest(problem,
    `The student asked to see the solution. Teach it in exactly this plain-text layout, one item per line:
1. <that step's math, in LaTeX between \\( and \\)> — <why it works, under 12 words>
2. <next step, same way>
Watch out: <the mistake students most often make here, one short sentence>
Key idea: <what makes the method work, one short sentence>
Use only as many steps as the solution needs. No headings, no bold, no other text. Ask no question${explainNext ? "; the student explains it back next" : ""}.`,
    "The student clicked Show Solution.", MESSAGE_SCHEMA);
}

export function explainRequest(problem: Problem, explanation: string): TurnRequest {
  return tutorRequest(problem, `The student solved the problem and is explaining why the method works. First write the assessment, then give the score:
1 = no relevant idea; 2 = one correct idea; 3 = several correct ideas that are not connected; 4 = ideas connected into a reason the method works.
Score the reasoning, not the writing: equations, sketches, and imperfect English are fine. In tutor_message: if the score is 4, name what they connected in a few words; otherwise name the missing connection in one short sentence. Ask no question: the student moves on next.`,
    `Student's explanation:\n${explanation}`, EXPLAIN_SCHEMA);
}

/** A fresh variant for the unassisted transfer check or a spaced review, solved privately. Runs outside the tutoring session. */
export function twinRequest(problem: Problem, avoid: string[] = []): TurnRequest {
  const used = [problem.statement, ...avoid].map((s) => `- ${s}`).join("\n");
  return {
    system: `You write practice problems. Write one new problem that tests exactly the same skill and method as the given one, at the same difficulty, with different numbers or functions. Write its math in LaTeX between \\( and \\). Then solve it privately:
- steps: the sequence a student would follow, each with its concrete result in plain math notation.
- final_answer: the final result alone.
- misconceptions: the errors students most often make on it.
Do not reuse any of these problems:\n${used}`,
    message: problem.statement,
    schema: TWIN_SCHEMA,
  };
}

export function transferEvaluateRequest(problem: Problem, twin: Twin, attempt: string): TurnRequest {
  return tutorRequest({ ...problem, statement: twin.statement, plan: twin.plan }, `This is an unassisted transfer check on a new problem. Set step_verdict:
- "correct" only if they reached the final answer with valid reasoning;
- "partial" if everything so far is right but unfinished;
- "incorrect" if any step is wrong;
- "no_attempt" if they asked for help or the answer without trying.
Set misconception to the idea behind an error, or null. In tutor_message: if correct, write only "Correct."; otherwise name the step to recheck in a few words, with no hint about how to fix it. A fresh problem comes next.`,
    `Student's work:\n${attempt}`, REPLY_SCHEMA);
}

export function reviewEvaluateRequest(problem: Problem, attempt: string): TurnRequest {
  return tutorRequest(problem, `This is a spaced review of a problem type the student finished before. It is a single try with no hints. Set step_verdict:
- "correct" only if they reached the final answer with valid reasoning;
- "partial" if everything so far is right but unfinished;
- "incorrect" if any step is wrong;
- "no_attempt" if they asked for help or the answer without trying.
Set misconception to the idea behind an error, or null. In tutor_message: if correct, write only "Correct."; otherwise say in a few words which step went wrong, without giving the fix or the answer. The student can ask to see the solution.`,
    `Student's work:\n${attempt}`, REPLY_SCHEMA);
}

/** A question with no definite answer: the tutor helps the learner think, but doesn't judge or answer it. */
export function discussRequest(problem: Problem, text: string): TurnRequest {
  return tutorRequest(problem, `This question has no single correct answer, so it isn't scored. Help the student think it through: respond to their idea with one short question that pushes them to support, test, or extend it. Don't give your own opinion, and don't write their answer for them.`,
    `Student's thinking:\n${text}`, MESSAGE_SCHEMA);
}

/** Sent in the same session when the leak guard catches a reply that gave away a result. */
export function leakRepairRequest(problem: Problem, leaked: string, schema: Record<string, unknown>): TurnRequest {
  return tutorRequest(problem, "Rewrite your last reply.",
    `Your last reply revealed "${leaked}", which the student has not reached yet. Rewrite it without stating that result or anything equivalent to it.`, schema);
}

/** Repeated in every message, because sessions started before a system prompt change keep the old one. */
const TERSE = "Write tutor_message as tersely as possible: only the words needed to make the point. No praise, greetings, or repeating the student's work back.";

/**
 * The system prompt stays identical on every turn: Claude Code records it on a conversation's
 * first request and reuses it verbatim on every resume, ignoring later text. So the problem,
 * the private solution, and this turn's instructions all travel in the message.
 */
function tutorRequest(problem: Pick<Problem, "statement" | "plan" | "sessionId">, move: string, message: string, schema: Record<string, unknown>, style = TERSE): TurnRequest {
  const plan = problem.plan
    ? `\n\n[Your private worked solution: use it to judge the student, but never reveal any result from it unless told to]\n${formatPlan(problem.plan)}`
    : "";
  return {
    sessionId: problem.sessionId ?? undefined,
    system: TUTOR_SYSTEM,
    message: `[Problem]\n${problem.statement}${plan}\n\n[This turn]\n${move}\n${style}\n\n${message}`,
    schema,
  };
}

function formatPlan(plan: Plan): string {
  const steps = plan.steps.map((s, i) => `${i + 1}. ${s.description}: ${s.result}`).join("\n");
  const errors = plan.misconceptions.map((m) => `- ${m}`).join("\n");
  return `${steps}\nFinal answer: ${plan.final_answer}\nCommon errors:\n${errors}`;
}
