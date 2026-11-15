// One tutoring turn: asking the model in the problem's own session, keeping its reply from
// giving away unreached results, and recording what happened.

import type { AgentRunner } from "../runners/types.ts";
import type { Plan, Problem, ProblemEvent, Store } from "../store.ts";
import { findLeak } from "./leak.ts";
import { leakRepairRequest, MESSAGE_SCHEMA } from "./moves.ts";
import type { TutorTurn } from "./moves.ts";
import { apply } from "./policy.ts";
import type { TutorEvent } from "./policy.ts";
import type { MessageReply } from "./replies.ts";
import { xpFor } from "./xp.ts";

export const LEAK_FALLBACK = "What's your next step, and why?";

/** A logged learner move: what the policy applies, plus what the log keeps about it. */
export type MoveEvent = Extract<ProblemEvent, { kind: TutorEvent["kind"] }>;

/**
 * Runs one tutoring turn in the problem's session. `guard` is the plan whose unreached results
 * the reply must not state, or null when nothing needs guarding; `learnerText` is what the learner
 * just wrote, which they've reached by writing it.
 */
export async function say<R extends MessageReply>(store: Store, runner: AgentRunner, problem: Problem, turn: TutorTurn<R>, guard: Plan | null, learnerText: string): Promise<R> {
  const res = await runner.turn(turn.request);
  if (!problem.sessionId) {
    store.updateProblem(problem.id, { sessionId: res.sessionId });
    problem.sessionId = res.sessionId;
  }
  const reply = turn.read(res.data, res.text);
  // A correct reply is shown only as "Correct", so its wording can't leak anything.
  if (!guard || ("step_verdict" in reply && reply.step_verdict === "correct")) return reply;

  const secrets = [guard.final_answer, ...guard.steps.map((s) => s.result)];
  const known = `${learnerWork(store, problem.id)}\n${learnerText}`;
  const leaked = findLeak(reply.tutor_message, secrets, known);
  if (!leaked) return reply;
  store.addEvent(problem.id, { kind: "leak_blocked", leaked });
  const repair = leakRepairRequest(problem, leaked, turn.request.schema ?? MESSAGE_SCHEMA);
  const res2 = await runner.turn(repair.request);
  const repaired = repair.read(res2.data, res2.text);
  // Keep the verdict from the first draft; only its wording was the problem.
  return { ...reply, tutor_message: findLeak(repaired.tutor_message, secrets, known) ? LEAK_FALLBACK : repaired.tutor_message };
}

/** Applies a move to the problem and logs it with the tutor's reply. Returns the problem as it is now. */
export function record(store: Store, problem: Problem, event: MoveEvent, reply: MessageReply): Problem {
  const xp = xpFor(problem.state, event);
  const state = apply(problem.state, event);
  store.updateProblem(problem.id, { state });
  store.addEvent(problem.id, event, xp);
  // A correct answer needs no commentary: the learner sees "Correct" and moves on.
  if ("verdict" in event && event.verdict === "correct") store.addEvent(problem.id, { kind: "correct" });
  else store.addEvent(problem.id, { kind: "tutor", text: reply.tutor_message });
  return { ...problem, state };
}

function learnerWork(store: Store, problemId: string): string {
  return store.events(problemId)
    .map((e) => (e.kind === "attempt" || e.kind === "explanation" || e.kind === "transfer" ? e.text : ""))
    .join("\n");
}
