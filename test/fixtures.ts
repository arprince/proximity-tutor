// Shared by the tutor service tests. Not a test file itself: `npm test` only runs *.test.ts.

import type { AgentRunner, Availability, TurnRequest, TurnResult } from "../src/runners/types.ts";
import { Store } from "../src/store.ts";
import type { Plan } from "../src/store.ts";
import * as moves from "../src/tutor/moves.ts";
import type { HintWaits, Verdict } from "../src/tutor/policy.ts";
import { Tutor } from "../src/tutor/tutor.ts";

/** Narrows a value that must exist at this point in a test; throws instead of using `!`. */
export function must<T>(value: T | null | undefined, what = "value"): T {
  if (value === null || value === undefined) throw new Error(`expected ${what} to exist`);
  return value;
}

export const PLAN: Plan = {
  final_answer: "6x + 2",
  steps: [
    { description: "expand f(x+h)", result: "3x^2 + 6xh + 3h^2 + 2x + 2h" },
    { description: "simplify the quotient", result: "6x + 3h + 2" },
  ],
  misconceptions: ["(x+h)^2 = x^2 + h^2"],
};

export const LIMIT = "limit-definition-of-the-derivative";
export const POWER = "power-rule";

/** Two question types, interleaved; the last problem names an unknown type. */
export const HOMEWORK = {
  looks_like_homework: true,
  note: null,
  title: "HW 2.1",
  skills: [{ id: "limit-def", label: "Limit definition of the derivative" }, { id: "power", label: "Power rule" }],
  problems: [
    { statement: "Find f'(x) for f(x) = 3x^2 + 2x.", gradable: true, skill: "limit-def" },
    { statement: "Differentiate x^5.", gradable: true, skill: "power" },
    { statement: "Differentiate x^7.", gradable: true, skill: "power" },
    { statement: "Odd one", gradable: true, skill: "algebra" },
  ],
};

/** Lesson notes for the power rule; one line states problem 1's private answer (PLAN's final_answer). */
export const LESSON = {
  builds: [],
  idea: ["A power of x has a derivative you can write down without a limit."],
  spot: ["The function is x raised to a constant."],
  rules: ["\\(\\frac{d}{dx}x^n = nx^{n-1}\\)", "The answer is 6x + 2."],
  pitfalls: ["Forgetting to lower the exponent by one."],
  transfer: [],
};

/** Answers each request by its schema, with tutor replies taken from a queue. */
export class FakeRunner implements AgentRunner {
  readonly id = "claude";
  readonly readsFiles = true;
  calls: TurnRequest[] = [];
  tutorReplies: unknown[] = [];
  extract: unknown = HOMEWORK;
  lesson: unknown = LESSON;
  twins = 0;

  async available(): Promise<Availability> {
    return { ok: true, version: "fake 1.0" };
  }

  async turn(req: TurnRequest): Promise<TurnResult> {
    this.calls.push(req);
    let data: unknown;
    if (req.schema === moves.EXTRACT_SCHEMA) {
      data = this.extract;
    } else if (req.schema === moves.LESSON_SCHEMA) {
      data = this.lesson;
    } else if (req.schema === moves.PLAN_SCHEMA) {
      data = PLAN;
    } else if (req.schema === moves.TWIN_SCHEMA) {
      this.twins++;
      data = { statement: `Find f'(x) for f(x) = ${this.twins + 3}x^2 + x.`, final_answer: `${2 * (this.twins + 3)}x + 1`, steps: [], misconceptions: [] };
    } else {
      data = this.tutorReplies.shift() ?? { tutor_message: "What would you try next?" };
    }
    return { sessionId: req.sessionId ?? "sess-1", text: JSON.stringify(data), data, durationMs: 1, costUsd: null, retried: false };
  }
}

export const verdict = (step_verdict: Verdict, tutor_message = "Noted.") => ({ tutor_message, step_verdict, misconception: null });

/** An explain-back reply: a real try, with no false statement, at a rubric level. */
export const graded = (score: number, tutor_message = "Noted.", grade: { engaged?: boolean; error?: string | null } = {}) =>
  ({ assessment: "graded", engaged: grade.engaged ?? true, error: grade.error ?? null, score, tutor_message });

export async function setup(extract: unknown = HOMEWORK, hintWaits?: HintWaits) {
  const store = new Store(":memory:");
  const runner = new FakeRunner();
  runner.extract = extract;
  const tutor = new Tutor(store, () => runner, hintWaits);
  const assignmentId = await tutor.createAssignment({ text: "HW", files: [] });
  const problems = must(store.assignment(assignmentId)).problems;
  return { store, runner, tutor, problems, problemId: must(problems[0]).id, assignmentId };
}

/** Solves a homework problem on the first try, which finishes it: only a mistake asks for an explanation. */
export async function solve(tutor: Tutor, runner: FakeRunner, problemId: string) {
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("correct"));
  return tutor.attempt(problemId, "6x + 2", null);
}

/** Solves a homework problem after one mistake, which asks for an explanation; the view is in the explain phase. */
export async function solveAfterMistake(tutor: Tutor, runner: FakeRunner, problemId: string) {
  await tutor.open(problemId);
  runner.tutorReplies.push(verdict("incorrect"), verdict("correct"));
  await tutor.attempt(problemId, "6x", null);
  return tutor.attempt(problemId, "6x + 2", null);
}

/** Opens a question type's Transfer Check and answers its first problem. A pass then asks for an explanation. */
export async function check(tutor: Tutor, runner: FakeRunner, assignmentId: string, skill: string, result: Verdict = "correct") {
  const view = await tutor.startCheck(assignmentId, skill);
  runner.tutorReplies.push(verdict(result));
  return tutor.transfer(view.id, "8x + 1", null);
}

/** Passes a question type's Transfer Check and skips its explanation, which finishes it. */
export async function passCheck(tutor: Tutor, runner: FakeRunner, assignmentId: string, skill: string) {
  const view = await check(tutor, runner, assignmentId, skill);
  return tutor.skipExplanation(view.id);
}
