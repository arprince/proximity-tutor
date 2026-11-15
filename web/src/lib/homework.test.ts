import { describe, expect, it } from "vitest";
import { listItems, nextStep, WRAP_UP } from "@/lib/homework";
import { stepPath } from "@/lib/paths";
import type { CheckSlot, ConfidenceView } from "@/lib/types";
import { assignment, problemSummary } from "@/test/fixtures";

const SLOT = { skill: "power", label: "Power rule", afterPosition: 1 };
const locked: CheckSlot = { ...SLOT, status: "locked" };
const open: CheckSlot = { ...SLOT, status: "open" };
const inProgress: CheckSlot = { ...SLOT, status: "inProgress", problemId: "c1" };

const confidence = (): ConfidenceView => ({ start: { status: "open" }, end: { status: "locked" }, lastPosition: 2 });

const twoProblems = [problemSummary({ id: "p1", position: 1 }), problemSummary({ id: "p2", position: 2, skill: "chain" })];

describe("listItems", () => {
  it("puts a Confidence Check at each end and each Transfer Check after its last problem", () => {
    const items = listItems(assignment({ problems: twoProblems, checks: [locked], confidence: confidence() }));
    expect(items.map((item) => item.kind)).toEqual(["confidence", "problem", "check", "problem", "confidence"]);
  });

  it("has no Confidence Checks when there's nothing to rate", () => {
    expect(listItems(assignment({ problems: twoProblems, confidence: null })).map((item) => item.kind)).toEqual(["problem", "problem"]);
  });
});

describe("reviews in the list", () => {
  const kinds = (items: ReturnType<typeof listItems>) => items.map((item) => (item.kind === "problem" ? item.problem.id : item.kind === "review" ? `R:${item.review.skill}:${item.review.status}` : item.kind));
  const three = [problemSummary({ id: "p1", position: 1, phase: "done" }), problemSummary({ id: "p2", position: 2, skill: "chain" }), problemSummary({ id: "p3", position: 3, skill: "power" })];

  it("puts a due review before the next unfinished problem", () => {
    const a = assignment({ problems: three, reviews: { due: [{ skill: "power", label: "Power rule", inProgress: false }], upcoming: [] } });
    expect(kinds(listItems(a))).toEqual(["p1", "R:power:due", "p2", "p3"]);
  });

  it("puts an upcoming review after the problem of another type that makes it due", () => {
    const a = assignment({ problems: three, reviews: { due: [], upcoming: [{ skill: "chain", label: "Chain rule", after: 1 }] } });
    expect(kinds(listItems(a))).toEqual(["p1", "p2", "p3", "R:chain:upcoming"]);
  });

  it("leaves out a review too few problems remain to bring due", () => {
    const a = assignment({ problems: three, reviews: { due: [], upcoming: [{ skill: "power", label: "Power rule", after: 2 }] } });
    expect(kinds(listItems(a))).toEqual(["p1", "p2", "p3"]);
  });

  it("puts a review due after the last problem at the end", () => {
    const done = three.map((p) => ({ ...p, phase: "done" as const }));
    const a = assignment({ problems: done, reviews: { due: [{ skill: "chain", label: "Chain rule", inProgress: true }], upcoming: [] } });
    expect(kinds(listItems(a))).toEqual(["p1", "p2", "p3", "R:chain:inProgress"]);
  });
});

describe("nextStep", () => {
  const review = { skill: "chain", label: "Chain rule", inProgress: false };

  it("returns to a review in progress before anything else", () => {
    const a = assignment({
      reviews: { due: [{ ...review, inProgress: true }], upcoming: [] },
      checks: [inProgress],
    });
    expect(nextStep(a)).toMatchObject({ kind: "review", skill: "chain" });
  });

  it("returns to a Transfer Check in progress, unless it's on screen", () => {
    const a = assignment({ checks: [inProgress], problems: [problemSummary({ phase: "done" })] });
    expect(nextStep(a)).toMatchObject({ kind: "check", skill: "power", label: "Go To Transfer Check" });
    expect(nextStep(a, "c1")).toEqual(WRAP_UP);
  });

  it("returns to a started problem before a due review", () => {
    const a = assignment({ reviews: { due: [review], upcoming: [] }, problems: [problemSummary({ phase: "explain" })] });
    expect(nextStep(a)).toEqual({ kind: "problem", id: "p1", label: "Back to your problem" });
  });

  it("takes a due review before new work", () => {
    expect(nextStep(assignment({ reviews: { due: [review], upcoming: [] } }))).toMatchObject({ kind: "review", label: "Review: Chain rule" });
  });

  it("opens the first Confidence Check before problem 1", () => {
    expect(nextStep(assignment({ confidence: confidence() }))).toEqual({ kind: "confidence", stage: "start", label: "Go To Confidence Check" });
  });

  it("skips a closed Transfer Check and the problem on screen", () => {
    const a = assignment({ problems: twoProblems, checks: [locked] });
    expect(nextStep(a, "p1")).toEqual({ kind: "problem", id: "p2", label: "Next Question" });
  });

  it("offers an open Transfer Check in list order", () => {
    const a = assignment({ problems: [problemSummary({ phase: "done" }), twoProblems[1] ?? problemSummary()], checks: [open] });
    expect(nextStep(a)).toMatchObject({ kind: "check" });
  });

  it("is the wrap-up when everything is done", () => {
    expect(nextStep(assignment({ problems: [problemSummary({ phase: "done" })] }))).toEqual(WRAP_UP);
  });
});

describe("stepPath", () => {
  it("gives every step a URL", () => {
    expect(stepPath("a1", { kind: "problem", id: "p2", label: "" })).toBe("/homework/a1/problems/p2");
    expect(stepPath("a1", { kind: "check", skill: "power", label: "" })).toBe("/homework/a1/checks/power");
    expect(stepPath("a1", { kind: "review", skill: "power", label: "" })).toBe("/homework/a1/reviews/power");
    expect(stepPath("a1", { kind: "confidence", stage: "end", label: "" })).toBe("/homework/a1/confidence/end");
    expect(stepPath("a1", WRAP_UP)).toBe("/homework/a1/wrap-up");
  });
});
