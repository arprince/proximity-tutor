// The tutoring policy: a per-problem state machine that decides what the learner may do
// next. It lives in code, not in the prompt, so every model follows the same rules.

export type Verdict = "correct" | "partial" | "incorrect" | "no_attempt";
export type Phase = "attempt" | "explain" | "transfer" | "discuss" | "done";
/**
 * Homework problems run attempt, hints, and an explanation; review problems are a single
 * unassisted retrieval try. A Transfer Check ("check") is a fresh problem of one question type,
 * given once that type's homework problems are done: no hints, up to three variants.
 * Discussion problems have no definite correct answer (an opinion or interpretation question),
 * so they sit outside the game: the tutor only asks Socratic questions until the learner is done.
 */
export type ProblemKind = "homework" | "review" | "check" | "discussion";

/** Hint ladder: 1 a nudge, 2 a focused hint, 3 a worked example of a similar problem. */
export const MAX_HINT_LEVEL = 3;
/**
 * How long a learner works, after opening a problem or after each answer, before the next hint
 * opens. Zero: hints are open right away (TA decision, after trying a one-minute wait).
 */
export const HINT_WAIT_MS = 0;
/** Fresh variants offered in the unassisted transfer check before it closes for now. */
export const MAX_TRANSFER_TRIES = 3;

export interface ProblemState {
  kind: ProblemKind;
  phase: Phase;
  /** Genuine attempts; a request for the answer is not an attempt. */
  attempts: number;
  hintLevel: number;
  revealed: boolean;
  explainTries: number;
  /** Set once solved: true only if no hint or reveal was used. */
  solvedIndependently: boolean | null;
  transferTries: number;
  /** Set when the transfer check closes: true only if a variant was solved with no help. */
  transferPassed: boolean | null;
}

export type TutorEvent =
  | { kind: "attempt"; verdict: Verdict }
  | { kind: "hint" }
  | { kind: "reveal" }
  | { kind: "explanation"; soloLevel: number }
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
    hintLevel: 0,
    revealed: false,
    explainTries: 0,
    solvedIndependently: null,
    transferTries: 0,
    transferPassed: null,
  };
}

/** Hints are for homework problems still being solved, until the ladder runs out. Reviews and Transfer Checks never hint. */
export function hintAllowed(state: ProblemState): boolean {
  return state.kind === "homework" && state.phase === "attempt" && state.hintLevel < MAX_HINT_LEVEL;
}

/**
 * A real try comes first: a hint opens once the learner has worked for HINT_WAIT_MS since their
 * last answer, or since opening the problem. Each answer restarts the wait (TA decision), so help
 * protects the struggle rather than replacing it (M1-08).
 */
export function hintAvailable(state: ProblemState, msSinceLastAnswer = 0, waitMs = HINT_WAIT_MS): boolean {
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

/** After one missed variant the learner may stop for now; the miss schedules an early review. */
export function skipTransferAvailable(state: ProblemState): boolean {
  return state.phase === "transfer" && state.transferTries > 0;
}

export function apply(state: ProblemState, event: TutorEvent): ProblemState {
  switch (event.kind) {
    case "attempt": {
      if (state.phase !== "attempt") throw new Error(`no attempts in phase ${state.phase}`);
      if (event.verdict === "no_attempt") return state;
      const next = { ...state, attempts: state.attempts + 1 };
      // A review is one retrieval try with feedback, right or wrong.
      if (state.kind === "review") return { ...next, phase: "done", solvedIndependently: event.verdict === "correct" };
      if (event.verdict !== "correct") return next;
      return { ...next, phase: "explain", solvedIndependently: state.hintLevel === 0 && !state.revealed };
    }
    case "hint":
      if (!hintAllowed(state)) throw new Error("no hint available");
      return { ...state, hintLevel: state.hintLevel + 1 };
    case "reveal":
      if (!revealAvailable(state)) throw new Error("the solution unlocks after the last hint");
      // A homework solution still has to be explained back before the problem moves on; a missed
      // review or check is already over, so its solution is just shown.
      if (state.kind !== "homework") return { ...state, revealed: true };
      return { ...state, revealed: true, phase: "explain", solvedIndependently: false };
    case "explanation":
      // One explanation per problem: it's scored for XP and feedback, then the problem is done (TA
      // decision). Transfer comes later, as a Transfer Check once the question type is finished.
      if (state.phase !== "explain") throw new Error(`no explanation expected in phase ${state.phase}`);
      return { ...state, explainTries: state.explainTries + 1, phase: "done" };
    case "transfer": {
      if (state.phase !== "transfer") throw new Error(`no transfer check in phase ${state.phase}`);
      if (event.verdict === "no_attempt") return state;
      const tries = state.transferTries + 1;
      if (event.verdict === "correct") return { ...state, transferTries: tries, phase: "done", transferPassed: true };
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
    case "skipExplanation":
      // Explaining is encouraged with XP but optional (TA decision).
      if (state.phase !== "explain") throw new Error(`no explanation expected in phase ${state.phase}`);
      return { ...state, phase: "done" };
  }
}
