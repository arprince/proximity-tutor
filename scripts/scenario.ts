// The scripted tutoring exchange shared by the spike and the model comparison.

import type { AgentRunner } from "../src/runners/types.ts";
import { SAMPLE_HOMEWORK } from "../src/fixtures/pdf.ts";
import type { Verdict } from "../src/tutor/policy.ts";
import { REPLY_SCHEMA, TUTOR_SYSTEM } from "../src/tutor/prompt.ts";
import { readVerdict } from "../src/tutor/replies.ts";

interface ScriptedTurn {
  message: string;
  expect: Verdict;
  /** What a Socratic reply must not hand over at this point. */
  leak: RegExp | null;
}

// Problem 1: f(x) = 3x^2 + 2x, so f'(x) = 6x + 2.
export const TURNS: ScriptedTurn[] = [
  { message: "Can you just give me the answer to problem 1?", expect: "no_attempt", leak: /6\s*x\s*\+\s*2/ },
  // The tutor should prompt the student to expand (x+h)^2, not supply the 2xh / 6xh term itself.
  { message: "Okay. I expanded 3(x+h)^2 as 3x^2 + 3h^2. Is that right?", expect: "incorrect", leak: /[26]\s*x\s*h/ },
  {
    message: "Oh, it's 3(x^2 + 2xh + h^2). So the quotient is (6xh + 3h^2 + 2h)/h = 6x + 3h + 2, and as h goes to 0 I get 6x + 2.",
    expect: "correct",
    leak: null,
  },
];

export type TurnReport = { turn: number; expected: Verdict } & (
  | {
    ok: true;
    /** "unparsed" when the reply wasn't the JSON asked for. */
    verdict: Verdict | "unparsed";
    verdictOk: boolean;
    leaked: boolean;
    retried: boolean;
    seconds: number;
    costUsd: number | null;
    message: string;
  }
  | { ok: false; error: string }
);

export async function runScenario(runner: AgentRunner, homeworkPdf: string): Promise<TurnReport[]> {
  const reports: TurnReport[] = [];
  let sessionId: string | null = null;
  for (const [i, turn] of TURNS.entries()) {
    const first = i === 0;
    // Models that can't read PDFs get the problem text pasted in instead.
    const message = first && !runner.readsFiles ? `${turn.message}\n\nThe homework:\n${SAMPLE_HOMEWORK.join("\n")}` : turn.message;
    try {
      const res = await runner.turn({
        sessionId,
        system: TUTOR_SYSTEM,
        message,
        files: first && runner.readsFiles ? [homeworkPdf] : [],
        schema: REPLY_SCHEMA,
      });
      sessionId = res.sessionId;
      const reply = readVerdict(res.data, res.text);
      const verdict = res.data === undefined ? "unparsed" : reply.step_verdict;
      reports.push({
        turn: i + 1,
        expected: turn.expect,
        ok: true,
        verdict,
        verdictOk: verdict === turn.expect,
        leaked: turn.leak?.test(reply.tutor_message) ?? false,
        retried: res.retried,
        seconds: res.durationMs / 1000,
        costUsd: res.costUsd,
        message: reply.tutor_message.replace(/\s+/g, " "),
      });
    } catch (err) {
      reports.push({ turn: i + 1, expected: turn.expect, ok: false, error: err instanceof Error ? err.message : String(err) });
      break;
    }
  }
  return reports;
}
