// Turns each tutoring move the policy allows into one model request. The policy decides
// what happens; these prompts only tell the model how to voice it.

import type { JsonSchema, TurnRequest } from "../runners/types.ts";
import type { AssignmentRecord, Plan, Problem, Twin } from "../store.ts";
import { MAX_HINT_LEVEL } from "./policy.ts";
import type { HintLevel } from "./policy.ts";
import { object, REPLY_SCHEMA, TUTOR_SYSTEM } from "./prompt.ts";
import { readExplain, readHint, readMessage, readReflect, readVerdict } from "./replies.ts";
import type { ExplainReply, HintReply, MessageReply, ReadReply, ReflectReply, VerdictReply } from "./replies.ts";
import type { AssignmentSummary } from "./views.ts";

/** One tutoring turn in the problem's session: what to ask, and how to read the reply it asks for. */
export interface TutorTurn<R extends MessageReply> {
  request: TurnRequest;
  read: ReadReply<R>;
}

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

// The assessment comes first so the model reasons before it commits to a grade; with the
// score first, Opus once praised an explanation while scoring it 1. Taking part, right math, and
// reasoning are graded apart, because each earns its own XP (see explanation.ts).
export const EXPLAIN_SCHEMA = object({
  assessment: { type: "string", description: "One or two sentences: what the explanation says, whether each mathematical statement in it is true, and whether its ideas connect into a reason the method works." },
  engaged: { type: "boolean", description: "True for a genuine attempt to explain this problem's method, even a weak or wrong one. False if it is blank, off-topic, a refusal, or only restates the answer." },
  error: { type: ["string", "null"], description: "The first false mathematical claim that affects the reasoning (a wrong rule, step, or result), in a few words; null if there is none. Slips of notation or wording don't count when the meaning is clear." },
  score: { type: "integer", enum: [1, 2, 3, 4, 5], description: "The SOLO level that matches the assessment." },
  tutor_message: { type: "string" },
});

export interface HomeworkInput {
  text: string | null;
  files: readonly string[];
}

export function extractRequest(input: HomeworkInput): TurnRequest {
  const ask = `First decide whether this is homework: a set of questions or problems to answer, usually numbered. If it isn't (for example an article, notes, or an essay), set looks_like_homework to false and say in note what it looks like; still list any questions it asks.
List every question or problem, in order, one entry per problem. Keep each statement complete, including any given functions and values, and write its math in LaTeX between \\( and \\).
Set gradable to true only if the question has a definite correct answer that can be checked, such as a computation, a derivation, or a fact. Set it to false for opinion, interpretation, or open-ended writing questions, such as "What is your opinion of The Catcher in the Rye?".
Group the gradable problems into question types: kinds of problem solved the same way, as short labels a student would recognize (for example "Power rule" or "u-substitution"), each with a short lowercase id. Use as few types as fit, at most 6; if every problem is solved the same way, use one. Tag each problem with its type's id. Also give the homework a short title.`;
  return {
    sessionId: null,
    system: "You read homework and list its questions exactly as written. Do not answer them.",
    message: input.text ? `${ask}\n\nHomework:\n${input.text}` : ask,
    files: input.files,
    schema: EXTRACT_SCHEMA,
  };
}

const lines = (description: string): JsonSchema => ({ type: "array", items: { type: "string" }, description });

/** Lesson notes, one list per part, in the order lesson.ts explains; `readLesson` there reads the reply. */
export const LESSON_SCHEMA = object({
  builds: lines("1 sentence: the earlier idea or skill this rests on, put as something to recall, so the student starts from what they already know."),
  idea: lines("2 or 3 short sentences in all: what this kind of problem asks for, and why its method works."),
  spot: lines("2 or 3 signs that a problem is this kind, from what it asks rather than how it looks."),
  rules: lines("2 to 4 rules, definitions, or facts it uses, each in general form with letters, and when it applies."),
  pitfalls: lines("2 or 3 mistakes students really make on this type: the mistake, why it's tempting, and a quick check that catches it."),
  transfer: lines("1 or 2 sentences: where else the same idea applies, in later topics or outside math class."),
});

/** Notes that teach a question type. The homework's statements only set the level; nothing is solved. */
export function lessonRequest(label: string, statements: readonly string[]): TurnRequest {
  const listed = statements.map((statement, i) => `${i + 1}. ${statement}`).join("\n");
  return {
    sessionId: null,
    system: "You write short study notes that teach one kind of problem. You never solve, work, or answer any specific problem.",
    message: `Write study notes for the question type "${label}", for a student about to practice it with a tutor who won't give answers.
Teach the ideas and their context only:
- No worked examples, sample problems, or answers, and no step-by-step method: planning the approach is the student's work.
- Don't solve, simplify, or mention the homework problems below, and don't use their functions or numbers. They only show the level to write for.
- State each rule in general form, with letters rather than numbers. Write math in LaTeX between \\( and \\).
Write for someone meeting this for the first time:
- Talk to the student as "you", in plain words, one or two short sentences per line.
- Define a term the first time you use it, and don't skip a step an expert would find obvious.
- Say why before how: the reason a rule works is what makes it stick.
- For each mistake, give a check the student can run on their own work, never the right result.
- Leave out history, trivia, and anything they won't use on this type.

Homework problems of this type (don't solve them):
${listed}`,
    files: [],
    schema: LESSON_SCHEMA,
  };
}

export function planRequest(problem: Problem): TurnRequest {
  return {
    sessionId: null,
    system: `You are preparing to tutor a student. Solve the problem completely and correctly.
- steps: the sequence a student would follow, each with its concrete result in plain math notation (for example 3x^2 + 6xh + 3h^2).
- final_answer: the final result alone.
- misconceptions: the errors students most often make on this problem.`,
    message: problem.statement,
    files: [],
    schema: PLAN_SCHEMA,
  };
}

// One grading standard for homework, Transfer Checks and reviews. A right answer with no work shown
// is correct: sheets often say "show your work", and with "correct only with valid reasoning" the
// model once marked a bare right answer "partial", which shows as Not Quite and costs the first try.
const VERDICT_RULES = `Set step_verdict to:
- "correct" if the final answer is right, in any equivalent form, and nothing in the work shown is wrong. A right final answer with no work shown is correct, even if the problem says to show work;
- "partial" if everything so far is right but the final answer isn't reached yet;
- "incorrect" if any step or the final answer is wrong;
- "no_attempt" if they asked for help or for the answer without trying.
Set misconception to the idea behind an error, or null.`;

export function evaluateRequest(problem: Problem, attempt: string): TutorTurn<VerdictReply> {
  return tutorTurn(problem, `The student submitted the work below. ${VERDICT_RULES}
In tutor_message: if correct, write only "Correct."; otherwise ask one short question that guides their next step.`,
    `Student's work:\n${attempt}`, REPLY_SCHEMA, readVerdict);
}

// The diagnosis comes first, so the hint is written for the gap the model named.
export const HINT_SCHEMA = object({
  gap: { type: "string", description: "One sentence: the specific knowledge the student's work shows they are missing." },
  tutor_message: { type: "string" },
});

/**
 * Each level fills the same gap a little more fully. The page labels them "The Idea", "The Rule",
 * and "A Simpler Example" (transcript.tsx), so each must be that kind of help.
 */
export const HINT_GUIDANCE: Record<HintLevel, string> = {
  1: "Say what idea is missing and where in their work it matters (if they haven't started, which part of the problem to start from), in one or two short sentences. Don't give the rule or formula yet.",
  2: "Give the rule or fact that fills the gap, written out in general form, then say where in this problem to use it and what it lets them do, in two short sentences at most. Don't do the step.",
  3: "Work a much simpler example with different numbers in at most four steps, one short line each, starting with a few words that say what the step does. Each line's math must be complete and correct on its own. End with one sentence telling the student to do the same on their problem.",
};

/**
 * Hints target what the student lacks rather than walking them to the answer, and they never ask
 * questions (TA decisions): a hint is help the student asked for, not another thing to answer.
 * They're written to be read once, quickly, by someone stuck: anchored to their own work, in
 * everyday words, and never repeating an earlier reply (the Dec 10 rewrite; see CONTEXT.md).
 */
const HINT_RULES = `Write it for a stuck student reading quickly:
- Talk to them as "you", in full sentences and everyday words. If you use a math term they may not know, say what it means in a few words.
- Point to the exact spot you mean in their work or the problem, by naming it (for example "the step where you split the fraction"), so they know where to look.
- Add something new: don't repeat what your earlier replies on this problem already said.
- Keep to one idea. Don't do their next step, don't state any result from your private solution, and don't ask any questions.`;

export function hintRequest(problem: Problem, level: HintLevel, errors: readonly string[]): TutorTurn<HintReply> {
  const noted = errors.length ? `\nErrors already noted in their work: ${errors.join("; ")}` : "";
  return tutorTurn(problem, `Hint ${level} of ${MAX_HINT_LEVEL}. First, in gap, work out the specific knowledge the student's work shows they are missing: a rule, a definition, a skipped step, or a misconception. If they haven't written anything yet, the gap is how to start. Then write a hint that supplies only that piece. ${HINT_GUIDANCE[level]}\n${HINT_RULES}${noted}`,
    "The student asked for a hint.", HINT_SCHEMA, readHint);
}

/**
 * The full solution, only ever sent when the student clicks Show Solution. It teaches through a
 * fixed, compact layout: each step's math with its reason, the usual mistake, and the key idea.
 */
export function revealRequest(problem: Pick<Problem, "statement" | "plan" | "sessionId">, explainNext: boolean): TutorTurn<MessageReply> {
  return tutorTurn(problem,
    `The student asked to see the solution. Teach it in exactly this plain-text layout, one item per line:
1. <that step's math, in LaTeX between \\( and \\)> — <why it works, under 12 words>
2. <next step, same way>
Watch out: <the mistake students most often make here, one short sentence>
Key idea: <what makes the method work, one short sentence>
Use only as many steps as the solution needs. No headings, no bold, no other text. Ask no question${explainNext ? "; the student explains it back next" : ""}.`,
    "The student clicked Show Solution.", MESSAGE_SCHEMA, readMessage);
}

/**
 * Taking part, right math, and connected reasoning are graded apart. An off-topic answer is SOLO's
 * prestructural level: it earns nothing, and on a first try the learner is told what an explanation
 * of this method needs, then gets one more try (M5-03, M5-06).
 */
export function explainRequest(problem: Pick<Problem, "statement" | "plan" | "sessionId">, explanation: string, at: { lastTry: boolean; transfer: boolean }): TutorTurn<ExplainReply> {
  const { lastTry, transfer } = at;
  const task = transfer
    ? "The student solved this new problem on their own and is explaining why the method works here, and what carried over from the problems they did before."
    : "The student solved the problem after a mistake and is explaining why the method works.";
  const offTopic = lastTry
    ? "say in one short sentence what an explanation of this method would address, for example why a step is allowed"
    : "say in one short sentence what an explanation of this method needs to address, for example why a step is allowed; they get one more try";
  return tutorTurn(problem, `${task} Grade it on SOLO. Score the reasoning, not the writing: equations, sketches, and imperfect English are fine. First write the assessment, then:
- engaged: true for a genuine attempt to explain this problem's method, even a weak or wrong one; false if it is blank, off-topic, a refusal, or only restates the answer;
- error: the first false mathematical claim that affects the reasoning (a wrong rule, step, or result), in a few words, or null if there is none. Slips of notation or wording, like writing f' for f, don't count when the meaning is clear;
- score, counting only correct ideas: 1 = no relevant idea; 2 = one correct idea, such as naming the rule; 3 = several correct ideas, or the steps listed in order, without saying why they work; 4 = ideas connected into a reason the method works; 5 = carried beyond this problem: when or why the method applies in general, or how it links to another kind of problem.
In tutor_message, at most two short sentences: if engaged is false, ${offTopic}. Otherwise, if there is an error, name it and give the true statement; and if the score is below 4, say what would turn their steps into a reason, using this problem (for example, why a step is allowed or what a condition pins down). If the score is 4 or 5 and there's no error, name what they connected in a few words. Ask no question.`,
    `Student's explanation:\n${explanation}`, EXPLAIN_SCHEMA, readExplain);
}

/** A fresh variant for the unassisted transfer check or a spaced review, solved privately. Runs outside the tutoring session. */
export function twinRequest(problem: Problem, avoid: readonly string[]): TurnRequest {
  const used = [problem.statement, ...avoid].map((s) => `- ${s}`).join("\n");
  return {
    system: `You write practice problems. Write one new problem that tests exactly the same skill and method as the given one, at the same difficulty, with different numbers or functions. Write its math in LaTeX between \\( and \\). Then solve it privately:
- steps: the sequence a student would follow, each with its concrete result in plain math notation.
- final_answer: the final result alone.
- misconceptions: the errors students most often make on it.
Do not reuse any of these problems:\n${used}`,
    sessionId: null,
    message: problem.statement,
    files: [],
    schema: TWIN_SCHEMA,
  };
}

export function transferEvaluateRequest(problem: Problem, twin: Twin, attempt: string): TutorTurn<VerdictReply> {
  return tutorTurn({ ...problem, statement: twin.statement, plan: twin.plan }, `This is an unassisted transfer check on a new problem. ${VERDICT_RULES}
In tutor_message: if correct, write only "Correct."; otherwise name the step to recheck in a few words, with no hint about how to fix it. A fresh problem comes next.`,
    `Student's work:\n${attempt}`, REPLY_SCHEMA, readVerdict);
}

export function reviewEvaluateRequest(problem: Problem, attempt: string): TutorTurn<VerdictReply> {
  return tutorTurn(problem, `This is a spaced review of a problem type the student finished before. It is a single try with no hints. ${VERDICT_RULES}
In tutor_message: if correct, write only "Correct."; otherwise say in a few words which step went wrong, without giving the fix or the answer. The student can ask to see the solution.`,
    `Student's work:\n${attempt}`, REPLY_SCHEMA, readVerdict);
}

/** A question with no definite answer: the tutor helps the learner think, but doesn't judge or answer it. */
export function discussRequest(problem: Problem, text: string): TutorTurn<MessageReply> {
  return tutorTurn(problem, `This question has no single correct answer, so it isn't scored. Help the student think it through: respond to their idea with one short question that pushes them to support, test, or extend it. Don't give your own opinion, and don't write their answer for them.`,
    `Student's thinking:\n${text}`, MESSAGE_SCHEMA, readMessage);
}

/** Sent in the same session when the leak guard catches a reply that gave away a result. Only its message is kept. */
export function leakRepairRequest(problem: Problem, leaked: string, schema: JsonSchema): TutorTurn<MessageReply> {
  return tutorTurn(problem, "Rewrite your last reply.",
    `Your last reply revealed "${leaked}", which the student has not reached yet. Rewrite it without stating that result or anything equivalent to it.`, schema, readMessage);
}

// The reasoning comes first, as with explanations. Each part earns its own XP (see reflection.ts).
export const REFLECTION_SCHEMA = object({
  assessment: { type: "string", description: "One or two sentences: what the reflection says about how the work went, what caused it, and what the student will do next time." },
  specific: { type: "boolean", description: "True if it points to something specific in this homework: a problem, a step, a mistake, a hint, or a result. False for general statements like 'it went fine'." },
  cause: { type: "boolean", description: "True if it names something the student did or could control that made a difference, such as a strategy or a habit. False if it names only ability, luck, or the problems being easy or hard." },
  plan: { type: "boolean", description: "True if it says a concrete thing the student will do, or keep doing, next time." },
  tutor_message: { type: "string" },
});

/** What the tutor knows of the homework when it reads a reflection, so it can tell a specific one from a general one. */
function homeworkRecord(a: AssignmentRecord, s: AssignmentSummary): string {
  const goal = s.goal ? `Goal: ${s.goal.text} (${s.goal.status === "met" ? "reached" : "not reached"})` : "No goal set.";
  const problems = a.problems.map((p) => `${p.position}. ${p.statement}`).join("\n");
  return `${s.title}\n${problems}\n${goal}
Finished ${s.finished} of ${s.problems} problems; ${s.solvedIndependently} without hints; ${s.hintsUsed} hints used; Transfer Checks passed: ${s.checks.passed} of ${s.checks.total}.`;
}

/**
 * The closing reflection: how the work went, what made the difference, and what's next. It runs
 * outside any problem's session. The note asks for the first missing part, about the work and
 * never the person (M5-06, M1-10).
 */
export function reflectRequest(a: AssignmentRecord, summary: AssignmentSummary, reflection: string): TutorTurn<ReflectReply> {
  return {
    request: {
      sessionId: null,
      system: TUTOR_SYSTEM,
      message: `[Homework]\n${homeworkRecord(a, summary)}

[This turn]
The student wrote a reflection on this homework. First write the assessment, then judge three things separately:
- specific: does it point to something specific in this homework?
- cause: does it name something the student did or could control that made the difference?
- plan: does it say a concrete thing to do next time?
Judge the thinking, not the writing: short, plain, or imperfect English is fine. In tutor_message: if all three are there, name the strongest part in a few words; otherwise ask for the first missing part in one short sentence, with an example from their work. No praise of the person, and no question beyond that one.
${TERSE}

Student's reflection:
${reflection}`,
      files: [],
      schema: REFLECTION_SCHEMA,
    },
    read: readReflect,
  };
}

/** Repeated in every message, because sessions started before a system prompt change keep the old one. */
const TERSE = "Write tutor_message as tersely as possible: only the words needed to make the point. No praise, greetings, or repeating the student's work back.";

/**
 * The system prompt stays identical on every turn: Claude Code records it on a conversation's
 * first request and reuses it verbatim on every resume, ignoring later text. So the problem,
 * the private solution, and this turn's instructions all travel in the message.
 */
function tutorTurn<R extends MessageReply>(problem: Pick<Problem, "statement" | "plan" | "sessionId">, move: string, message: string, schema: JsonSchema, read: ReadReply<R>): TutorTurn<R> {
  const plan = problem.plan
    ? `\n\n[Your private worked solution: use it to judge the student, but never reveal any result from it unless told to]\n${formatPlan(problem.plan)}`
    : "";
  return {
    request: {
      sessionId: problem.sessionId,
      system: TUTOR_SYSTEM,
      message: `[Problem]\n${problem.statement}${plan}\n\n[This turn]\n${move}\n${TERSE}\n\n${message}`,
      files: [],
      schema,
    },
    read,
  };
}

function formatPlan(plan: Plan): string {
  const steps = plan.steps.map((s, i) => `${i + 1}. ${s.description}: ${s.result}`).join("\n");
  const errors = plan.misconceptions.map((m) => `- ${m}`).join("\n");
  return `${steps}\nFinal answer: ${plan.final_answer}\nCommon errors:\n${errors}`;
}
