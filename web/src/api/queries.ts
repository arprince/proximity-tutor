// What the page reads from the server.

import { queryOptions } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { VariantKind } from "@/api/client";

export const appQuery = queryOptions({
  queryKey: ["app"],
  queryFn: () => api.state(),
});

export const homeworkQuery = (id: string) =>
  queryOptions({
    queryKey: ["homework", id],
    queryFn: () => api.assignment(id),
  });

export const summaryQuery = (homeworkId: string) =>
  queryOptions({
    queryKey: ["homework", homeworkId, "summary"],
    queryFn: () => api.summary(homeworkId),
  });

/**
 * A question type's lesson notes. The tutor writes them the first time, so that read can take a
 * while; after that the server answers at once. They're read again whenever they're shown, since
 * the server leaves out results of problems planned since, and the last copy shows meanwhile.
 */
export const lessonQuery = (homeworkId: string, skill: string) =>
  queryOptions({
    queryKey: ["lesson", homeworkId, skill],
    staleTime: 0,
    queryFn: () => api.lesson(homeworkId, skill),
  });

/** The first open has the tutor plan the problem, so this can take a while. */
export const problemQuery = (id: string) =>
  queryOptions({
    queryKey: ["problem", id],
    queryFn: () => api.openProblem(id),
  });

/**
 * The problem id of a question type's Transfer Check or review, which the tutor writes if there
 * isn't one in progress. It's never cached: a finished review's next round is a new problem.
 */
export const variantQuery = (homeworkId: string, kind: VariantKind, skill: string) =>
  queryOptions({
    queryKey: ["variant", homeworkId, kind, skill],
    staleTime: 0,
    gcTime: 0,
    queryFn: async ({ client }) => {
      const problem = await api.startVariant(homeworkId, kind, skill);
      client.setQueryData(problemQuery(problem.id).queryKey, problem);
      await client.invalidateQueries({ queryKey: homeworkQuery(homeworkId).queryKey });
      return problem.id;
    },
  });
