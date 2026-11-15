// What the learner sees of one problem: its transcript and what they can do next.

import { assertNever } from "../narrow.ts";
import type { Problem, Store, TutorEventRow } from "../store.ts";
import { CRITERIA, criteriaMet } from "./explanation.ts";
import type { ExplanationGrade } from "./explanation.ts";
import { hintAvailable, MAX_HINT_LEVEL, MAX_TRANSFER_TRIES, revealAvailable, skipTransferAvailable } from "./policy.ts";
import type { ProblemState, Verdict } from "./policy.ts";
import type { CriterionResult, NoteTag, Outcome, ProblemView, TranscriptEntry } from "./views.ts";
import { XP } from "./xp.ts";

/** Verdicts the learner sees as "Not Quite": anything short of a finished, correct answer. */
const NOT_QUITE: readonly Verdict[] = ["incorrect", "partial"];

/**
 * Feeling certain of a wrong answer is the fluency illusion: the learner won't look for an error
 * they're sure isn't there, so the mismatch is named right away (M1-08), as a strategy to use,
 * not a judgment of the learner (M5-06, M1-10).
 */
export const SURE_BUT_WRONG = "You were certain, but a step is off. When an answer feels certain, check each step against the rule it uses before you send it.";

export function problemView(store: Store, problem: Problem, hintWaitMs: number): ProblemView {
  const { state } = problem;
  const events = store.events(problem.id);
  return {
    id: problem.id,
    kind: problem.kind,
    position: problem.position,
    statement: problem.statement,
    skill: problem.skill,
    skillLabel: problem.kind === "discussion" ? "Discussion" : store.skillLabel(problem.skill),
    phase: state.phase,
    hintLevel: state.hintLevel,
    maxHints: MAX_HINT_LEVEL,
    hintAvailable: hintAvailable(state, msSince(lastAnswerAt(problem, events)), hintWaitMs),
    revealAvailable: revealAvailable(state),
    outcome: outcome(state),
    legacyCheck: state.kind === "homework" && state.transferPassed !== null ? (state.transferPassed ? "passed" : "missed") : "none",
    transferTries: state.transferTries,
    maxTransferTries: MAX_TRANSFER_TRIES,
    skipTransferAvailable: skipTransferAvailable(state),
    explainRetry: state.phase === "explain" && state.explainTries > 0,
    transcript: transcript(events),
  };
}

function outcome(state: ProblemState): Outcome {
  switch (state.kind) {
    case "discussion":
      return "unscored";
    case "check":
      return state.transferPassed === null ? "open" : state.transferPassed ? "solo" : "missed";
    case "review":
      return state.solvedIndependently === null ? "open" : state.solvedIndependently ? "solo" : "missed";
    case "homework":
      return state.solvedIndependently === null ? "open" : state.solvedIndependently ? "solo" : "helped";
    default:
      return assertNever(state.kind);
  }
}

export function msSinceLastAnswer(store: Store, problem: Problem): number {
  return msSince(lastAnswerAt(problem, store.events(problem.id)));
}

/** When the hint wait last restarted: the latest genuine answer, or opening the problem. */
function lastAnswerAt(problem: Problem, events: readonly TutorEventRow[]): string | null {
  const answer = events.filter((e) => e.kind === "attempt" && e.verdict !== "no_attempt").at(-1);
  return answer?.at ?? problem.openedAt;
}

function msSince(iso: string | null): number {
  return iso ? Date.now() - Date.parse(iso) : 0;
}

function gradeEntry(grade: ExplanationGrade): TranscriptEntry {
  const met = criteriaMet(grade);
  return { role: "grade", criteria: CRITERIA.map((criterion): CriterionResult => ({ criterion, met: met[criterion], xp: XP.explanation[criterion] })) };
}

function transcript(events: readonly TutorEventRow[]): TranscriptEntry[] {
  return events.flatMap((e, i): TranscriptEntry[] => {
    switch (e.kind) {
      case "tutor": {
        const answered = events[i - 1];
        const entry: TranscriptEntry = { role: "tutor", text: e.text, tag: answered ? replyTag(answered) : null };
        // The note follows the tutor's reply, which names the step that's off.
        return answered && sureButWrong(answered) ? [entry, { role: "sureButWrong", text: SURE_BUT_WRONG }] : [entry];
      }
      case "correct":
        return [{ role: "correct", text: "Correct" }];
      case "twin":
        return [{ role: "problem", text: e.statement }];
      case "attempt":
      case "transfer":
      case "discuss":
        return [{ role: "learner", text: e.text, xp: e.xp }];
      case "explanation":
        return [{ role: "learner", text: e.text, xp: e.xp }, gradeEntry(e.grade)];
      // Hints and solutions carry a label, so asking for one needs no line of its own. Calibration
      // notes are no longer shown, including ones saved before that.
      case "hint":
      case "reveal":
      case "calibration":
        return [];
      case "skipTransfer":
        return [{ role: "note", text: "Finished for now. This question type comes back in a review." }];
      case "finishDiscussion":
        return [{ role: "note", text: "Marked as done" }];
      case "skipExplanation":
        return [{ role: "note", text: "Skipped the explanation" }];
      case "leak_blocked":
        return [{ role: "note", text: "The tutor's draft gave too much away, so it was rewritten." }];
      default:
        return assertNever(e);
    }
  });
}

/** Whether the learner was certain of an answer that wasn't right. */
function sureButWrong(e: TutorEventRow): boolean {
  return (e.kind === "attempt" || e.kind === "transfer") && e.call === "overconfident";
}

/** A tutor reply is tagged by the event it answers, which is always the one just before it. */
function replyTag(answered: TutorEventRow): NoteTag | null {
  switch (answered.kind) {
    case "hint":
      return "hint";
    case "reveal":
      return "solution";
    case "attempt":
    case "transfer":
      return NOT_QUITE.includes(answered.verdict) ? "notQuite" : null;
    default:
      return null;
  }
}
