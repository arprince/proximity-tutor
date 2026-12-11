// Sample server replies, and a stub server that returns them. Tests build on these with spreads.

import { vi } from "vitest";
import { api } from "@/api/client";
import type { AppState, AssignmentSummary, AssignmentView, GoalView, LessonView, ProblemSummary, ProblemView } from "@/lib/types";

export const appState = (overrides: Partial<AppState> = {}): AppState => ({
  runner: "claude",
  readsFiles: true,
  runners: [
    { id: "claude", label: "Claude Code", ok: true, version: "2.1.0" },
    { id: "codex", label: "Codex", ok: false, reason: "not found" },
  ],
  assignments: [{ id: "a1", title: "Calc 3" }],
  progress: { xp: 0, calibration: { calibrated: 0, total: 0 } },
  goals: [
    { id: "solo", label: "Solve at least one problem without hints" },
    { id: "explain", label: "Explain one answer with connected reasoning" },
  ],
  xpRules: [
    { title: "Solving", rules: [{ action: "Right on the first try, with no hints", xp: 40 }, { action: "Passing a Transfer Check, which has no hints", xp: 50 }] },
    { title: "Planning and looking back", rules: [{ action: "Reaching your goal", xp: 50 }] },
  ],
  ...overrides,
});

export const problemSummary = (overrides: Partial<ProblemSummary> = {}): ProblemSummary => ({
  id: "p1",
  position: 1,
  kind: "homework",
  statement: "Find \\(f'(x)\\) for \\(f(x) = x^2\\).",
  skill: "power",
  phase: "attempt",
  ...overrides,
});

const GOAL_TEXT = "Solve at least one problem without hints";

/** A preset goal, still open. */
export const goal = (): GoalView => ({ text: GOAL_TEXT, xp: 50, tracked: true, status: "open", progress: "No problem solved without hints yet." });
export const goalMet = (): GoalView => ({ text: GOAL_TEXT, xp: 50, tracked: true, status: "met" });
/** A goal the learner wrote, which they check off at wrap-up. */
export const ownGoal = (text: string): GoalView => ({ text, xp: 50, tracked: false, status: "open" });

export const assignment = (overrides: Partial<AssignmentView> = {}): AssignmentView => ({
  id: "a1",
  title: "Calc 3",
  notice: null,
  goal: goal(),
  skills: [{ id: "power", label: "Power rule", percent: 20 }],
  reviews: { due: [], upcoming: [] },
  checks: [],
  confidence: null,
  problems: [problemSummary()],
  progress: { done: 0, total: 1 },
  xp: { earned: 0, possible: 85 },
  ...overrides,
});

export const problem = (overrides: Partial<ProblemView> = {}): ProblemView => ({
  id: "p1",
  kind: "homework",
  position: 1,
  statement: "Find \\(f'(x)\\) for \\(f(x) = x^2\\).",
  skill: "power",
  skillLabel: "Power rule",
  phase: "attempt",
  hintLevel: 0,
  maxHints: 3,
  hint: { status: "open", faded: false },
  revealAvailable: false,
  outcome: "open",
  legacyCheck: "none",
  transferTries: 0,
  maxTransferTries: 3,
  skipTransferAvailable: false,
  explainRetry: false,
  transcript: [],
  ...overrides,
});

export const summary = (overrides: Partial<AssignmentSummary> = {}): AssignmentSummary => ({
  title: "Calc 3",
  goal: goal(),
  reflection: null,
  reflectionParts: [
    { part: "specific", xp: 2, earned: false },
    { part: "cause", xp: 2, earned: false },
    { part: "plan", xp: 2, earned: false },
  ],
  problems: 3,
  finished: 3,
  solvedIndependently: 2,
  hintsUsed: 1,
  checks: { passed: 1, total: 1 },
  explanations: { sent: 1, engaged: 1, idea: 1, steps: 1, connected: 0, beyond: 0 },
  skillConfidence: null,
  reviews: { right: 0, total: 0 },
  discussions: 0,
  calibration: { calibrated: 2, total: 3 },
  xp: 120,
  next: "Next time, start with the chain rule.",
  ...overrides,
});

export const lessonView = (overrides: Partial<LessonView> = {}): LessonView => ({
  skill: "power",
  label: "Power rule",
  sections: [
    { part: "idea", lines: ["A power of x has a derivative you can write down without a limit."] },
    { part: "rules", lines: ["\\(\\frac{d}{dx}x^n = nx^{n-1}\\)"] },
  ],
  ...overrides,
});

type Api = typeof api;

/** Stubs the server with one homework open on problem 1. A test overrides whichever replies it cares about. */
export function stubApi(overrides: Partial<Api> = {}) {
  const replies: Api = {
    state: () => Promise.resolve(appState()),
    assignment: () => Promise.resolve(assignment()),
    summary: () => Promise.resolve(summary()),
    lesson: () => Promise.resolve(lessonView()),
    addHomework: () => Promise.resolve({ id: "a1" }),
    setGoal: () => Promise.resolve(assignment()),
    checkOwnGoal: () => Promise.resolve(summary()),
    rateConfidence: () => Promise.resolve(assignment()),
    reflect: () => Promise.resolve(summary()),
    openProblem: () => Promise.resolve(problem()),
    startVariant: () => Promise.resolve(problem()),
    move: () => Promise.resolve(problem()),
    setRunner: () => Promise.resolve({}),
    reset: () => Promise.resolve({}),
    ...overrides,
  };
  vi.spyOn(api, "state").mockImplementation(replies.state);
  vi.spyOn(api, "assignment").mockImplementation(replies.assignment);
  vi.spyOn(api, "summary").mockImplementation(replies.summary);
  vi.spyOn(api, "lesson").mockImplementation(replies.lesson);
  vi.spyOn(api, "addHomework").mockImplementation(replies.addHomework);
  vi.spyOn(api, "setGoal").mockImplementation(replies.setGoal);
  vi.spyOn(api, "checkOwnGoal").mockImplementation(replies.checkOwnGoal);
  vi.spyOn(api, "rateConfidence").mockImplementation(replies.rateConfidence);
  vi.spyOn(api, "reflect").mockImplementation(replies.reflect);
  vi.spyOn(api, "openProblem").mockImplementation(replies.openProblem);
  vi.spyOn(api, "startVariant").mockImplementation(replies.startVariant);
  vi.spyOn(api, "move").mockImplementation(replies.move);
  vi.spyOn(api, "setRunner").mockImplementation(replies.setRunner);
  vi.spyOn(api, "reset").mockImplementation(replies.reset);
  return vi.mocked(api);
}
