// The Confidence Checks that bracket a homework, and how the closing ratings compare with the work.

import { isRecord } from "../narrow.ts";
import type { AssignmentRecord, Problem, Store } from "../store.ts";
import type { Ratings } from "./calibration.ts";
import { judgeSkillCall, readRating, SKILL_CALL_NOTES } from "./calibration.ts";
import type { ConfidenceStage, Evidence } from "./calibration.ts";
import { TutorError } from "./errors.ts";
import { allDone, scoredProblems } from "./problems.ts";
import type { AssignmentSummary, CheckSlot, ConfidenceResult, ConfidenceView } from "./views.ts";

export function confidenceView(store: Store, a: AssignmentRecord, checks: readonly CheckSlot[]): ConfidenceView | null {
  const scored = scoredProblems(a.problems);
  if (!scored.length) return null;
  const saved = store.assignmentOwnEvents(a.id);
  const ratings = (stage: ConfidenceStage): Ratings | null => saved.flatMap((e) => (e.kind === "confidence" && e.stage === stage ? [e.ratings] : []))[0] ?? null;
  const start = ratings("start");
  const end = ratings("end");
  const started = scored.some((p) => p.state.attempts > 0 || p.state.phase !== "attempt");
  return {
    start: start ? { status: "done", ratings: start } : { status: started ? "skipped" : "open" },
    end: end ? { status: "done", ratings: end, results: results(store, a, scored, checks, start, end) } : { status: allDone(scored) ? "open" : "locked" },
    lastPosition: Math.max(...a.problems.map((p) => p.position)),
  };
}

function results(store: Store, a: AssignmentRecord, scored: Problem[], checks: readonly CheckSlot[], start: Ratings | null, end: Ratings): ConfidenceResult[] {
  const slots = new Map(checks.map((c) => [c.skill, c]));
  return store.assignmentSkills(a.id).map((s): ConfidenceResult => {
    const [evidence, evidenceText] = skillEvidence(scored.filter((p) => p.skill === s.id), slots.get(s.id) ?? null);
    // A missing rating reads as the neutral middle one, which judges as calibrated, as before.
    const rating = end[s.id] ?? 2;
    const call = judgeSkillCall(rating, evidence);
    return { skill: s.id, label: s.label, start: start?.[s.id] ?? null, end: rating, evidenceText, call, note: SKILL_CALL_NOTES[call] };
  });
}

/** Checks a Confidence Check can be saved now, and returns a 1 to 3 rating for every question type. */
export function readRatings(store: Store, a: AssignmentRecord, view: ConfidenceView | null, stage: ConfidenceStage, ratings: unknown): Ratings {
  if (!view) throw new TutorError("This homework has no scored questions to rate.");
  const check = view[stage];
  if (check.status === "done") throw new TutorError("You've already done this Confidence Check.");
  if (check.status !== "open") throw new TutorError(stage === "start" ? "The starting Confidence Check is only for before you begin." : "Finish every problem first.");
  const given = isRecord(ratings) ? ratings : {};
  const clean: Ratings = {};
  for (const s of store.assignmentSkills(a.id)) {
    const r = readRating(given[s.id]);
    if (r === null) throw new TutorError(`Rate your confidence with ${s.label}.`, 400);
    clean[s.id] = r;
  }
  return clean;
}

export function skillConfidenceChange(view: ConfidenceView | null): AssignmentSummary["skillConfidence"] {
  if (view?.start.status !== "done" || view.end.status !== "done") return null;
  const { results } = view.end;
  const rose = results.filter((r) => r.start !== null && r.end > r.start).length;
  const matched = results.filter((r) => r.call === "calibrated").length;
  return { rose, matched, total: results.length };
}

/** What the work shows about one question type: its Transfer Check first, else the share solved without hints. */
function skillEvidence(problems: Problem[], check: CheckSlot | null): [Evidence, string] {
  if (check?.status === "done") return check.passed ? ["strong", "Passed its Transfer Check"] : ["weak", "Missed its Transfer Check"];
  const alone = problems.filter((p) => p.state.solvedIndependently).length;
  if (alone * 2 >= problems.length) return ["strong", `Solved ${alone} of ${problems.length} without hints`];
  if (alone === 0) return ["weak", "Needed hints on every problem"];
  return ["mixed", `Solved ${alone} of ${problems.length} without hints`];
}
