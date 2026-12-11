// What a route knows from its URL. These suspend until the data has loaded.

import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useMatch, useParams } from "react-router";
import { appQuery, homeworkQuery, problemQuery } from "@/api/queries";
import { PROBLEM_ROUTE } from "@/lib/paths";
import type { AppState, AssignmentView, ProblemView } from "@/lib/types";

type RouteParam = "homeworkId" | "problemId" | "skill" | "stage";

export function useRouteParam(name: RouteParam): string {
  const value = useParams()[name];
  if (value === undefined) throw new Error(`This route has no :${name}.`);
  return value;
}

export const useHomeworkId = (): string => useRouteParam("homeworkId");

export const useAppState = (): AppState => useSuspenseQuery(appQuery).data;

export const useHomework = (): AssignmentView => useSuspenseQuery(homeworkQuery(useHomeworkId())).data;

/** The problem on screen, once its page has loaded it; null elsewhere. It never fetches. */
export function useProblemOnScreen(): ProblemView | null {
  const problemId = useMatch(PROBLEM_ROUTE)?.params.problemId ?? "";
  const { data } = useQuery({ ...problemQuery(problemId), enabled: false });
  return data ?? null;
}
