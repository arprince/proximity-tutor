// What a route knows from its URL. These suspend until the data has loaded.

import { useSuspenseQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { appQuery, homeworkQuery } from "@/api/queries";
import type { AppState, AssignmentView } from "@/lib/types";

type RouteParam = "homeworkId" | "problemId" | "skill" | "stage";

export function useRouteParam(name: RouteParam): string {
  const value = useParams()[name];
  if (value === undefined) throw new Error(`This route has no :${name}.`);
  return value;
}

export const useHomeworkId = (): string => useRouteParam("homeworkId");

export const useAppState = (): AppState => useSuspenseQuery(appQuery).data;

export const useHomework = (): AssignmentView => useSuspenseQuery(homeworkQuery(useHomeworkId())).data;
