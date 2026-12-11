// Every screen is a URL. Routes are declared in router.tsx; these build links to them.

import type { NextStep } from "@/lib/homework";
import { assertNever } from "@/lib/types";
import type { ConfidenceStage } from "@/lib/types";

export const PROBLEM_ROUTE = "/homework/:homeworkId/problems/:problemId";
export const CHECK_ROUTE = "/homework/:homeworkId/checks/:skill";
export const REVIEW_ROUTE = "/homework/:homeworkId/reviews/:skill";

export const paths = {
  home: "/",
  homework: (id: string) => `/homework/${id}`,
  goal: (id: string) => `/homework/${id}/goal`,
  problem: (homeworkId: string, problemId: string) => `/homework/${homeworkId}/problems/${problemId}`,
  check: (homeworkId: string, skill: string) => `/homework/${homeworkId}/checks/${skill}`,
  review: (homeworkId: string, skill: string) => `/homework/${homeworkId}/reviews/${skill}`,
  confidence: (homeworkId: string, stage: ConfidenceStage) => `/homework/${homeworkId}/confidence/${stage}`,
  wrapUp: (id: string) => `/homework/${id}/wrap-up`,
};

export function stepPath(homeworkId: string, step: NextStep): string {
  switch (step.kind) {
    case "review":
      return paths.review(homeworkId, step.skill);
    case "check":
      return paths.check(homeworkId, step.skill);
    case "problem":
      return paths.problem(homeworkId, step.id);
    case "confidence":
      return paths.confidence(homeworkId, step.stage);
    case "summary":
      return paths.wrapUp(homeworkId);
    default:
      return assertNever(step);
  }
}
