// What follows directly from a homework: the order of its list, and what comes next.

import { assertNever } from "@/lib/types";
import type { AssignmentView, CheckSlot, ConfidenceStage, ConfidenceView, ProblemSummary } from "@/lib/types";

/** A question type's next review, placed in the list where it comes due. */
export type ReviewItem = { skill: string; label: string } & (
  | { status: "due" | "inProgress" }
  /** Due once the problem at `afterPosition` is finished, if the order holds. */
  | { status: "upcoming"; afterPosition: number }
);

export type ListItem =
  | { kind: "problem"; problem: ProblemSummary }
  | { kind: "check"; check: CheckSlot }
  | { kind: "review"; review: ReviewItem }
  | { kind: "confidence"; stage: ConfidenceStage; confidence: ConfidenceView };

/**
 * Where each review goes. A due one sits before the next unfinished problem, or at the end once
 * every problem is done. An upcoming one waits `after` more finished problems of other types, so
 * it sits after the one that will make it due; if too few are left, it won't come due in this
 * homework and isn't listed.
 */
function placeReviews(a: AssignmentView): { before: Map<string, ReviewItem[]>; after: Map<string, ReviewItem[]>; end: ReviewItem[] } {
  const before = new Map<string, ReviewItem[]>();
  const after = new Map<string, ReviewItem[]>();
  const end: ReviewItem[] = [];
  const add = (map: Map<string, ReviewItem[]>, id: string, item: ReviewItem): void => {
    map.set(id, [...(map.get(id) ?? []), item]);
  };
  const unfinished = a.problems.filter((p) => p.kind === "homework" && p.phase !== "done");
  for (const r of a.reviews.due) {
    const item: ReviewItem = { skill: r.skill, label: r.label, status: r.inProgress ? "inProgress" : "due" };
    const [next] = unfinished;
    if (next) add(before, next.id, item);
    else end.push(item);
  }
  for (const r of a.reviews.upcoming) {
    const trigger = unfinished.filter((p) => p.skill !== r.skill)[r.after - 1];
    if (trigger) add(after, trigger.id, { skill: r.skill, label: r.label, status: "upcoming", afterPosition: trigger.position });
  }
  return { before, after, end };
}

/**
 * The homework list in order: a Confidence Check first, each Transfer Check right after the last
 * problem of its type, each review where it comes due, and a closing Confidence Check last.
 */
export function listItems(a: AssignmentView): ListItem[] {
  const reviews = placeReviews(a);
  const asItems = (list: readonly ReviewItem[] | undefined): ListItem[] => (list ?? []).map((review) => ({ kind: "review", review }));
  const items = a.problems.flatMap((problem): ListItem[] => [
    ...asItems(reviews.before.get(problem.id)),
    { kind: "problem", problem },
    ...a.checks.filter((check) => check.afterPosition === problem.position).map((check): ListItem => ({ kind: "check", check })),
    ...asItems(reviews.after.get(problem.id)),
  ]);
  items.push(...asItems(reviews.end));
  const { confidence } = a;
  return confidence ? [{ kind: "confidence", stage: "start", confidence }, ...items, { kind: "confidence", stage: "end", confidence }] : items;
}

export type NextStep =
  | { kind: "review"; skill: string; label: string }
  | { kind: "check"; skill: string; label: string }
  | { kind: "problem"; id: string; label: string }
  | { kind: "confidence"; stage: ConfidenceStage; label: string }
  | { kind: "summary"; label: string };

export const WRAP_UP: NextStep = { kind: "summary", label: "Wrap up this homework" };

const GO_TO_CHECK = "Go To Transfer Check";

/**
 * The next thing to work on: anything already in progress, then a due review, then the first
 * unfinished item in the list that's open, and the wrap-up once everything is done. `skip`
 * leaves out the problem on screen.
 */
export function nextStep(a: AssignmentView, skip: string | null = null): NextStep {
  const reviewing = a.reviews.due.find((r) => r.inProgress);
  if (reviewing) return { kind: "review", skill: reviewing.skill, label: `Review: ${reviewing.label}` };
  const checking = a.checks.find((c) => c.status === "inProgress" && c.problemId !== skip);
  if (checking) return { kind: "check", skill: checking.skill, label: GO_TO_CHECK };
  const started = a.problems.find((p) => (p.phase === "explain" || p.phase === "transfer") && p.id !== skip);
  if (started) return { kind: "problem", id: started.id, label: "Back to your problem" };
  const due = a.reviews.due[0];
  if (due) return { kind: "review", skill: due.skill, label: `Review: ${due.label}` };
  for (const item of listItems(a)) {
    switch (item.kind) {
      case "confidence":
        if (item.confidence[item.stage].status === "open") {
          return { kind: "confidence", stage: item.stage, label: "Go To Confidence Check" };
        }
        break;
      case "check":
        if (item.check.status === "open") {
          return { kind: "check", skill: item.check.skill, label: GO_TO_CHECK };
        }
        break;
      // Reviews in progress or due were offered above, ahead of the list.
      case "review":
        break;
      case "problem":
        if (item.problem.phase !== "done" && item.problem.id !== skip) {
          return { kind: "problem", id: item.problem.id, label: "Next Question" };
        }
        break;
      default:
        return assertNever(item);
    }
  }
  return WRAP_UP;
}

