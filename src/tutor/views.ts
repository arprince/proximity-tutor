// What the server and the browser send each other. Both sides import these with `import type`,
// which is erased before the browser's modules are served, so the browser never requests this file.

// Only modules that never import the store may be imported here, since the browser type-checks
// everything these reach.
import type { RunnerId, RunnerStatus } from "../runners/types.ts";
import type { GoalId, GoalStatus } from "../store/records.ts";
import type { Call, ConfidenceStage, Rating, Ratings } from "./calibration.ts";
import type { Criterion } from "./explanation.ts";
import type { LessonPart } from "./lesson.ts";
import type { ReflectionGrade, ReflectionPart } from "./reflection.ts";
import type { HintLevel, HintsUsed, Phase, ProblemKind } from "./policy.ts";
import type { XpSection } from "./xp.ts";

export type { ConfidenceStage, Criterion, GoalId, HintLevel, LessonPart, Phase, ProblemKind, Rating, Ratings, ReflectionGrade, ReflectionPart, RunnerStatus, XpSection };

export interface Calibration {
  calibrated: number;
  total: number;
}

export interface Progress {
  xp: number;
  calibration: Calibration;
}

export interface AppState {
  runner: RunnerId;
  readsFiles: boolean;
  runners: RunnerStatus[];
  assignments: { id: string; title: string }[];
  progress: Progress;
  goals: { id: GoalId; label: string }[];
  /** How XP is earned, for "How XP works". */
  xpRules: XpSection[];
}

/** What a tutor reply answers: a wrong or unfinished answer, or a request for a hint or solution. */
export type NoteTag = "notQuite" | "hint" | "solution";

/** One part of an explanation's grade, and the XP it pays. */
export interface CriterionResult {
  criterion: Criterion;
  met: boolean;
  xp: number;
}

export type TranscriptEntry =
  /** `tag` is null on a reply that answers something else, like an explanation. */
  | { role: "tutor"; text: string; tag: Exclude<NoteTag, "hint"> | null }
  /** A hint knows its place on the ladder, so its label can say what kind of help it is. */
  | { role: "tutor"; text: string; tag: "hint"; level: HintLevel }
  /** `xp` is what the step earned, 0 for nothing. */
  | { role: "learner"; text: string; xp: number }
  /** How an explanation was graded, part by part. */
  | { role: "grade"; criteria: CriterionResult[] }
  | { role: "note" | "problem" | "correct"; text: string };

/**
 * How a problem went. "solo" is solved with no help (or a review or Transfer Check passed);
 * "helped" is solved after a hint or the solution; "missed" is a review or Transfer Check that
 * didn't go well; "open" isn't settled yet. Discussion questions aren't scored.
 */
export type Outcome = "open" | "solo" | "helped" | "missed" | "unscored";

/**
 * The next hint: none to give here, open now, or held back until a time. `faded` says the skill bar
 * is past halfway, so each hint waits a minute after the problem opens or an answer is sent.
 */
export type HintSlot = { status: "none" } | { status: "open"; faded: boolean } | { status: "waiting"; opensAt: string };

export interface ProblemView {
  id: string;
  kind: ProblemKind;
  position: number;
  statement: string;
  skill: string;
  skillLabel: string;
  phase: Phase;
  hintLevel: HintsUsed;
  maxHints: number;
  hint: HintSlot;
  revealAvailable: boolean;
  outcome: Outcome;
  /** A Transfer Check a homework problem had of its own, before they moved into the list. */
  legacyCheck: "none" | "passed" | "missed";
  transferTries: number;
  maxTransferTries: number;
  skipTransferAvailable: boolean;
  /** True after an off-topic explanation, while its one more try is open. */
  explainRetry: boolean;
  transcript: TranscriptEntry[];
}

export interface ReviewQueue {
  due: { skill: string; label: string; inProgress: boolean }[];
  /**
   * The reviews the rest of the homework will bring if it's worked in list order and each review
   * and Transfer Check goes well: each comes due once the problem at `afterPosition` is finished.
   */
  upcoming: { skill: string; label: string; afterPosition: number }[];
}

/** Preset goals are checked by the tutor as the learner works; a goal the learner wrote is checked by the learner. */
export type GoalView = { text: string; xp: number } & (
  /** `progress` says where the learner stands. */
  | { tracked: true; status: "open"; progress: string }
  | { tracked: true; status: "met" }
  | { tracked: false; status: GoalStatus }
);

/** One Transfer Check line item: listed right after the last problem of its question type. */
export type CheckSlot = { skill: string; label: string; afterPosition: number } & (
  /** Some problem of its type isn't done yet. */
  | { status: "locked" }
  | { status: "open" }
  | { status: "inProgress"; problemId: string }
  /** `problemId` is null for a check done inside its homework problem, before they moved into the list. */
  | { status: "done"; passed: boolean; problemId: string | null }
);

/** How one question type's end rating compares with the work. */
export interface ConfidenceResult {
  skill: string;
  label: string;
  /** Null when the starting check was skipped. */
  start: Rating | null;
  end: Rating;
  evidenceText: string;
  call: Call;
  note: string;
}

/** The two Confidence Check line items: "C" before the first problem and after the last item. */
export interface ConfidenceView {
  /** A "before" rating means something only before any work, so the start check is skipped once work begins. */
  start: { status: "open" | "skipped" } | { status: "done"; ratings: Ratings };
  /** The end check opens once every problem is done. */
  end: { status: "locked" | "open" } | { status: "done"; ratings: Ratings; results: ConfidenceResult[] };
  /** The last problem, for "opens after problem N". */
  lastPosition: number;
}

export type ProblemSummary = Pick<ProblemView, "id" | "position" | "kind" | "statement" | "skill" | "phase">;

/** A question type's lesson notes: teaching and context only, with no line that states one of this homework's results. */
export interface LessonView {
  skill: string;
  label: string;
  sections: { part: LessonPart; lines: string[] }[];
}

export interface SkillBar {
  id: string;
  label: string;
  percent: number;
}

export interface AssignmentView {
  id: string;
  title: string;
  notice: string | null;
  goal: GoalView | null;
  skills: SkillBar[];
  reviews: ReviewQueue;
  checks: CheckSlot[];
  /** Null when there are no scored question types to rate. */
  confidence: ConfidenceView | null;
  problems: ProblemSummary[];
  /** Line items finished, of every item in the homework list. */
  progress: { done: number; total: number };
  /** XP earned on this homework, of the most it can pay. A review adds its share once it comes due. */
  xp: { earned: number; possible: number };
}

/** The learner's latest reflection, with the tutor's grade and note on it. */
export type ReflectionView =
  | { text: string; graded: true; grade: ReflectionGrade; feedback: string }
  /** Saved before reflections were graded. */
  | { text: string; graded: false };

export interface AssignmentSummary {
  title: string;
  goal: GoalView | null;
  /** Null until the learner reflects. */
  reflection: ReflectionView | null;
  /** What each part of a reflection is worth, and whether an earlier reflection already earned it. */
  reflectionParts: { part: ReflectionPart; xp: number; earned: boolean }[];
  problems: number;
  finished: number;
  solvedIndependently: number;
  hintsUsed: number;
  checks: { passed: number; total: number };
  /** Explanations sent, and how many met each part of the grade. */
  explanations: { sent: number } & Record<Criterion, number>;
  /** From the start and end Confidence Checks, when both were done. */
  skillConfidence: { rose: number; matched: number; total: number } | null;
  reviews: { right: number; total: number };
  /** Questions with no definite answer, worked through outside the game. */
  discussions: number;
  calibration: Calibration;
  xp: number;
  next: string;
}

/** What the browser sends. A goal is one of the presets; goals learners wrote before that are still shown. */
export type GoalChoice = { kind: GoalId };

export interface HomeworkUpload {
  text: string;
  /** A PDF or image, base64-encoded. */
  file: { name: string; data: string } | null;
}
