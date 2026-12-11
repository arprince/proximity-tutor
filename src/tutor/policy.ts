// The tutoring policy: a per-problem state machine that decides what the learner may do
// next. It lives in code, not in the prompt, so every model follows the same rules.

import { oneOf } from "../narrow.ts";
import type { ExplanationGrade } from "./explanation.ts";

export const VERDICTS = ["correct", "partial", "incorrect", "no_attempt"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const PHASES = ["attempt", "explain", "transfer", "discuss", "done"] as const;
export type Phase = (typeof PHASES)[number];
/**
 * Homework problems run attempt, hints, and an explanation; review problems are a single
 * unassisted retrieval try. A Transfer Check ("check") is a fresh problem of one question type,
 * given once that type's homework problems are done: no hints, up to three variants.
 * Discussion problems have no definite correct answer (an opinion or interpretation question),
 * so they sit outside the game: the tutor only asks Socratic questions until the learner is done.
 */
export const PROBLEM_KINDS = ["homework", "review", "check", "discussion"] as const;
export type ProblemKind = (typeof PROBLEM_KINDS)[number];
/** What the learner's upload can contain; reviews and Transfer Checks are written later. */
export type HomeworkKind = Extract<ProblemKind, "homework" | "discussion">;

/** Hint ladder: 1 names the missing idea, 2 states the rule, 3 shows it on a simpler example. */
export const HINT_LEVELS = [1, 2, 3] as const;
export type HintLevel = (typeof HINT_LEVELS)[number];
export const MAX_HINT_LEVEL = 3 satisfies HintLevel;
/** Hints used so far. */
export type HintsUsed = 0 | HintLevel;

/** The hint after `used`, or null once the ladder is used up. */
export function nextHintLevel(used: HintsUsed): HintLevel | null {
  return oneOf(used + 1, HINT_LEVELS);
}

/**
 * Explain-back rubric, SOLO's levels (M5-03): 1 prestructural, no relevant idea; 2 unistructural,
 * one correct idea; 3 multistructural, several correct ideas or the steps, unconnected; 4
 * relational, connected into a reason the method works; 5 extended abstract, carried beyond this
 * problem. Only correct ideas count toward a level.
 */
export type SoloLevel = 1 | 2 | 3 | 4 | 5;
export const CONNECTED: SoloLevel = 4;

/** The nearest rubric level to a model's score; anything unreadable is the lowest. */
export function readSoloLevel(score: unknown): SoloLevel {
  const n = typeof score === "number" ? Math.round(score) : 1;
  return n >= 5 ? 5 : n === 4 ? 4 : n === 3 ? 3 : n === 2 ? 2 : 1;
}
/**
 * How long a learner works, after opening a problem or after each answer, before the next hint
 * opens. Support fades as skill grows (scaffolding, in the zone of proximal development the tutor
 * is named for): hints are open right away while a skill is new, and wait a minute once its skill
 * bar is past halfway, so a learner who can now do more tries on their own first.
 */
export interface HintWaits {
  /** While the skill bar is at or below FADE_ABOVE_PERCENT. */
  learning: number;
  /** Once the skill bar is above it. */
  practiced: number;
}
export const HINT_WAITS: HintWaits = { learning: 0, practiced: 60_000 };
/** The skill bar's percent above which hints wait. */
export const FADE_ABOVE_PERCENT = 50;
/** Fresh variants offered in the unassisted transfer check before it closes for now. */
export const MAX_TRANSFER_TRIES = 3;

export interface ProblemState {
  kind: ProblemKind;
  phase: Phase;
  /** Genuine attempts; a request for the answer is not an attempt. */
  attempts: number;
  /** Attempts judged incorrect. Unfinished work that's right so far isn't a mistake. */
  misses: number;
  hintLevel: HintsUsed;
  revealed: boolean;
  /** Set once solved: true only if no hint or reveal was used. */
  solvedIndependently: boolean | null;
  transferTries: number;
  /** Set when the transfer check closes: true only if a variant was solved with no help. */
  transferPassed: boolean | null;
  /** Explanations sent. One that's off-topic gets a second try. */
  explainTries: number;
}

export type TutorEvent =
  | { kind: "attempt"; verdict: Verdict }
  | { kind: "hint" }
  | { kind: "reveal" }
  | { kind: "explanation"; grade: ExplanationGrade }
  | { kind: "transfer"; verdict: Verdict }
  | { kind: "skipTransfer" }
  | { kind: "discuss" }
  | { kind: "finishDiscussion" }
  | { kind: "skipExplanation" };

export function initialState(kind: ProblemKind = "homework"): ProblemState {
  return {
    kind,
    phase: kind === "discussion" ? "discuss" : kind === "check" ? "transfer" : "attempt",
    attempts: 0,
    misses: 0,
    hintLevel: 0,
    revealed: false,
    solvedIndependently: null,
    transferTries: 0,
    transferPassed: null,
    explainTries: 0,
  };
}

/** Explanations sent before the problem is done: an off-topic one gets one more try (Sadler: feedback works when the learner can act on it). */
export const MAX_EXPLAIN_TRIES = 2;

/**
 * A homework problem asks for an explanation only when the learner got something wrong on the way:
 * an incorrect attempt (Papert: errors lead us to study what went wrong). A first-try solve already
 * shows the method; a shown solution is explained back from `reveal`.
 */
function explainsAfter(state: ProblemState): boolean {
  return state.misses > 0;
}

/** Hints are for homework problems still being solved, until the ladder runs out. Reviews and Transfer Checks never hint. */
export function hintAllowed(state: ProblemState): boolean {
  return state.kind === "homework" && state.phase === "attempt" && state.hintLevel < MAX_HINT_LEVEL;
}

/** A hint opens once `waitMs` has passed since the learner's last answer, or since opening the problem. */
export function hintAvailable(state: ProblemState, msSinceLastAnswer = 0, waitMs = HINT_WAITS.learning): boolean {
  return hintAllowed(state) && msSinceLastAnswer >= waitMs;
}

/** Answer-last: the full solution is offered only after the whole hint ladder. */
export function revealAvailable(state: ProblemState): boolean {
  if (state.revealed) return false;
  if (state.kind === "homework") return state.phase === "attempt" && state.hintLevel >= MAX_HINT_LEVEL;
  // A missed review or a Transfer Check that ended without a pass: the solution, if the learner asks.
  if (state.kind === "review") return state.phase === "done" && state.solvedIndependently === false;
  if (state.kind === "check") return state.phase === "done" && state.transferPassed === false;
  return false;
}

/** After one missed variant the learner may stop for now. */
export function skipTransferAvailable(state: ProblemState): boolean {
  return state.phase === "transfer" && state.transferTries > 0;
}

export function apply(state: ProblemState, event: TutorEvent): ProblemState {
  switch (event.kind) {
    case "attempt": {
      if (state.phase !== "attempt") throw new Error(`no attempts in phase ${state.phase}`);
      if (event.verdict === "no_attempt") return state;
      const next = { ...state, attempts: state.attempts + 1, misses: state.misses + (event.verdict === "incorrect" ? 1 : 0) };
      // A review is one retrieval try with feedback, right or wrong.
      if (state.kind === "review") return { ...next, phase: "done", solvedIndependently: event.verdict === "correct" };
      if (event.verdict !== "correct") return next;
      return { ...next, phase: explainsAfter(next) ? "explain" : "done", solvedIndependently: state.hintLevel === 0 && !state.revealed };
    }
    case "hint": {
      const level = nextHintLevel(state.hintLevel);
      if (!hintAllowed(state) || level === null) throw new Error("no hint available");
      return { ...state, hintLevel: level };
    }
    case "reveal":
      if (!revealAvailable(state)) throw new Error("the solution unlocks after the last hint");
      // A homework solution still has to be explained back before the problem moves on; a missed
      // review or check is already over, so its solution is just shown.
      if (state.kind !== "homework") return { ...state, revealed: true };
      return { ...state, revealed: true, phase: "explain", solvedIndependently: false };
    case "explanation": {
      if (state.phase !== "explain") throw new Error(`no explanation expected in phase ${state.phase}`);
      // One optional explanation per problem (TA decisions), unless it was off-topic: then one more
      // try, since the learner hasn't explained anything yet. Transfer comes later, as a Transfer Check.
      const tries = state.explainTries + 1;
      return { ...state, explainTries: tries, phase: event.grade.engaged || tries >= MAX_EXPLAIN_TRIES ? "done" : "explain" };
    }
    case "skipExplanation":
      if (state.phase !== "explain") throw new Error(`no explanation expected in phase ${state.phase}`);
      return { ...state, phase: "done" };
    case "transfer": {
      if (state.phase !== "transfer") throw new Error(`no transfer check in phase ${state.phase}`);
      if (event.verdict === "no_attempt") return state;
      const tries = state.transferTries + 1;
      // A passed Transfer Check is explained: what carried over to the new problem (high-road transfer, M1-08).
      if (event.verdict === "correct") return { ...state, transferTries: tries, phase: state.kind === "check" ? "explain" : "done", transferPassed: true };
      if (tries >= MAX_TRANSFER_TRIES) return { ...state, transferTries: tries, phase: "done", transferPassed: false };
      return { ...state, transferTries: tries };
    }
    case "skipTransfer":
      if (!skipTransferAvailable(state)) throw new Error("try the transfer problem at least once first");
      return { ...state, phase: "done", transferPassed: false };
    case "discuss":
      if (state.phase !== "discuss") throw new Error(`no discussion in phase ${state.phase}`);
      return { ...state, attempts: state.attempts + 1 };
    case "finishDiscussion":
      if (state.phase !== "discuss") throw new Error(`no discussion in phase ${state.phase}`);
      return { ...state, phase: "done" };
  }
}
