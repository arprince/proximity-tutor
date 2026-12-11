// What the learner sees of one problem: its transcript and what they can do next.

import { assertNever } from "../narrow.ts";
import type { Problem, ProblemEvent, Store, TutorEventRow } from "../store.ts";
import { CRITERIA, criteriaMet } from "./explanation.ts";
import type { ExplanationGrade } from "./explanation.ts";
import { masteryPercent } from "./bkt.ts";
import { FADE_ABOVE_PERCENT, hintAllowed, hintAvailable, MAX_HINT_LEVEL, MAX_TRANSFER_TRIES, revealAvailable, skipTransferAvailable } from "./policy.ts";
import type { HintWaits, ProblemState, Verdict } from "./policy.ts";
import type { CriterionResult, HintSlot, Outcome, ProblemView, TranscriptEntry } from "./views.ts";
import { XP } from "./xp.ts";

/** Verdicts the learner sees as "Not Quite": anything short of a finished, correct answer. */
const NOT_QUITE: readonly Verdict[] = ["incorrect", "partial"];

export function problemView(store: Store, problem: Problem, hintWaits: HintWaits): ProblemView {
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
    hint: hintSlot(store, problem, hintWaits),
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

/** Whether the next hint is open. Once the problem's skill bar is past halfway, it waits a while (see `waitStart`). */
export function hintSlot(store: Store, problem: Problem, waits: HintWaits): HintSlot {
  if (!hintAllowed(problem.state)) return { status: "none" };
  const faded = masteryPercent(store.mastery(problem.skill)) > FADE_ABOVE_PERCENT;
  const waitMs = faded ? waits.practiced : waits.learning;
  const since = waitStart(problem, store.assignmentEvents(problem.assignmentId));
  if (hintAvailable(problem.state, msSince(since), waitMs)) return { status: "open", faded };
  // Not opened yet counts as opening now, as msSince does.
  const opensAt = (since ? Date.parse(since) : Date.now()) + waitMs;
  return { status: "waiting", opensAt: new Date(opensAt).toISOString() };
}

/** Work the learner sent: an answer, an explanation, or a discussion reply. Asking for help isn't work. */
function isWork(e: ProblemEvent): boolean {
  switch (e.kind) {
    case "attempt":
    case "transfer":
      return e.verdict !== "no_attempt";
    case "explanation":
    case "discuss":
      return true;
    case "hint":
    case "reveal":
    case "skipExplanation":
    case "skipTransfer":
    case "finishDiscussion":
    case "tutor":
    case "correct":
    case "calibration":
    case "twin":
    case "leak_blocked":
      return false;
    default:
      return assertNever(e);
  }
}

/**
 * When the hint wait last restarted: opening this problem, or the learner's latest work anywhere in
 * the homework, whichever is later; null before the problem is opened. Work elsewhere counts so a
 * problem looked at early, while its skill was still new, doesn't use up its minute while the
 * learner works on another one (TA's hint test, Nov 24). Taking a hint isn't work, so it doesn't
 * restart the wait.
 */
function waitStart(problem: Problem, homeworkEvents: readonly TutorEventRow[]): string | null {
  const opened = problem.openedAt;
  const worked = homeworkEvents.filter(isWork).at(-1)?.at ?? null;
  if (!opened || !worked) return opened;
  return Date.parse(worked) > Date.parse(opened) ? worked : opened;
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
      case "tutor":
        return [tutorEntry(e.text, events[i - 1])];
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

/** A tutor reply is labeled by the event it answers, which is always the one just before it. */
function tutorEntry(text: string, answered: TutorEventRow | undefined): TranscriptEntry {
  switch (answered?.kind) {
    case "hint":
      return { role: "tutor", text, tag: "hint", level: answered.level };
    case "reveal":
      return { role: "tutor", text, tag: "solution" };
    case "attempt":
    case "transfer":
      return { role: "tutor", text, tag: NOT_QUITE.includes(answered.verdict) ? "notQuite" : null };
    default:
      return { role: "tutor", text, tag: null };
  }
}
