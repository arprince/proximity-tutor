// Every request the page makes. Nothing else calls fetch.

import type { AppState, AssignmentSummary, AssignmentView, ConfidenceStage, GoalChoice, HomeworkUpload, LessonView, ProblemKind, ProblemView, Rating, Ratings, RunnerId } from "@/lib/types";

/** One thing a learner can do on a problem. The shape of each is what its route expects. `confidence` is null when unrated. */
export type Move =
  | { kind: "attempt" | "transfer"; text: string; confidence: Rating | null }
  | { kind: "explain" | "discuss"; text: string }
  | { kind: "hint" | "reveal" | "skip-explanation" | "skip-transfer" | "finish-discussion" };

export type MoveKind = Move["kind"];
export type AnswerMove = Extract<Move, { kind: "attempt" | "transfer" }>;
export type VariantKind = Extract<ProblemKind, "check" | "review">;

/** A GET, or a POST with a JSON body. */
type Send = { method: "GET" } | { method: "POST"; body: unknown };

const GET: Send = { method: "GET" };
const post = (body: unknown): Send => ({ method: "POST", body });

async function request<T>(path: string, send: Send): Promise<T> {
  const res = await fetch(
    path,
    send.method === "GET" ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(send.body) },
  );
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = typeof data === "object" && data !== null && "error" in data ? data.error : null;
    throw new Error(typeof error === "string" ? error : `Request failed (${res.status}).`);
  }
  // The one trusted boundary: the server builds these from the same types.
  return data as T;
}

/** What a route returns that the page doesn't read. */
type Ignored = Record<string, unknown>;

export const api = {
  state: () => request<AppState>("/api/state", GET),
  assignment: (id: string) => request<AssignmentView>(`/api/assignments/${id}`, GET),
  summary: (id: string) => request<AssignmentSummary>(`/api/assignments/${id}/summary`, GET),
  lesson: (id: string, skill: string) => request<LessonView>(`/api/assignments/${id}/lessons/${skill}`, GET),
  addHomework: (upload: HomeworkUpload) => request<{ id: string }>("/api/assignments", post(upload)),
  setGoal: (id: string, choice: GoalChoice) => request<AssignmentView>(`/api/assignments/${id}/goal`, post(choice)),
  checkOwnGoal: (id: string, met: boolean) => request<AssignmentSummary>(`/api/assignments/${id}/goal-check`, post({ met })),
  rateConfidence: (id: string, stage: ConfidenceStage, ratings: Ratings) => request<AssignmentView>(`/api/assignments/${id}/confidence`, post({ stage, ratings })),
  reflect: (id: string, text: string) => request<AssignmentSummary>(`/api/assignments/${id}/reflection`, post({ text })),
  openProblem: (id: string) => request<ProblemView>(`/api/problems/${id}/open`, post({})),
  startVariant: (id: string, kind: VariantKind, skill: string) => request<ProblemView>(`/api/assignments/${id}/${kind}s/${skill}/start`, post({})),
  move: (id: string, { kind, ...body }: Move) => request<ProblemView>(`/api/problems/${id}/${kind}`, post(body)),
  setRunner: (id: RunnerId) => request<Ignored>("/api/runner", post({ id })),
  reset: () => request<Ignored>("/api/reset", post({})),
};
