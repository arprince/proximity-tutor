// What the page changes on the server. Failures become a toast (see query-client.ts).

import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { Move } from "@/api/client";
import { appQuery, homeworkQuery, problemQuery, summaryQuery } from "@/api/queries";
import { useCelebrate } from "@/components/celebrations";
import { useHomeworkId } from "@/hooks/use-route-data";
import { toBase64 } from "@/lib/files";
import { paths } from "@/lib/paths";
import type { ConfidenceStage, GoalChoice, GoalView, HomeworkUpload, ProblemView, Ratings, RunnerStatus } from "@/lib/types";

/** Reloads what a save can change, and reports what it earned. Call it after the save, before the cache updates. */
async function refreshHomework(client: QueryClient, homeworkId: string): Promise<{ earned: number; reached: GoalView | null }> {
  const xpBefore = client.getQueryData(appQuery.queryKey)?.progress.xp ?? 0;
  const goalBefore = client.getQueryData(homeworkQuery(homeworkId).queryKey)?.goal;
  const [app, homework] = await Promise.all([client.fetchQuery({ ...appQuery, staleTime: 0 }), client.fetchQuery({ ...homeworkQuery(homeworkId), staleTime: 0 })]);
  await client.invalidateQueries({ queryKey: summaryQuery(homeworkId).queryKey });
  return {
    earned: app.progress.xp - xpBefore,
    reached: homework.goal?.status === "met" && goalBefore?.status !== "met" ? homework.goal : null,
  };
}

const moveKey = (problemId: string) => ["move", problemId];

/**
 * Makes moves on a problem. `pending` is the move it's waiting on, kept in the mutation cache so it
 * survives the learner leaving the problem and coming back while the tutor replies.
 */
export function useProblemMove(problem: ProblemView) {
  const homeworkId = useHomeworkId();
  const client = useQueryClient();
  const celebrate = useCelebrate();

  const { mutate } = useMutation({
    mutationKey: moveKey(problem.id),
    mutationFn: (move: Move) => api.move(problem.id, move),
    onSuccess: async (after) => {
      const { reached } = await refreshHomework(client, homeworkId);
      client.setQueryData(problemQuery(after.id).queryKey, after);
      if (reached) celebrate(reached);
    },
  });

  const pending = useMutationState({
    filters: { mutationKey: moveKey(problem.id), status: "pending" },
    select: (mutation) => mutation.state.variables as Move,
  });

  return { send: mutate, pending: pending[0] ?? null };
}

/** Asks whether anything is still in flight, for what can't safely happen during a reply. */
export function useIsTutorBusy(): () => boolean {
  const client = useQueryClient();
  return () => client.isFetching() + client.isMutating() > 0;
}

export function useAddHomework() {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    // The add homework dialog stays open with everything in it, so its message only needs a moment.
    meta: { errorToastMs: 2500 },
    mutationFn: async ({ text, file }: { text: string; file: File | null }): Promise<{ id: string }> => {
      const upload: HomeworkUpload = { text, file: file && { name: file.name, data: await toBase64(file) } };
      return api.addHomework(upload);
    },
    onSuccess: async ({ id }) => {
      await client.invalidateQueries({ queryKey: appQuery.queryKey });
      void navigate(paths.homework(id));
    },
  });
}

export function useSetGoal(homeworkId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (choice: GoalChoice) => api.setGoal(homeworkId, choice),
    onSuccess: (homework) => {
      client.setQueryData(homeworkQuery(homeworkId).queryKey, homework);
    },
  });
}

/** A goal the learner wrote is theirs to check off at wrap-up. */
export function useCheckOwnGoal(homeworkId: string) {
  const client = useQueryClient();
  const celebrate = useCelebrate();
  return useMutation({
    mutationFn: (met: boolean) => api.checkOwnGoal(homeworkId, met),
    onSuccess: async () => {
      const { reached } = await refreshHomework(client, homeworkId);
      if (reached) celebrate(reached);
    },
  });
}

export function useRateConfidence(homeworkId: string, stage: ConfidenceStage) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (ratings: Ratings) => {
      await api.rateConfidence(homeworkId, stage, ratings);
      return refreshHomework(client, homeworkId);
    },
  });
}

export function useReflect(homeworkId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (text: string) => {
      await api.reflect(homeworkId, text);
      return refreshHomework(client, homeworkId);
    },
  });
}

export function useChangeRunner() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (runner: RunnerStatus) => api.setRunner(runner.id),
    onSuccess: (_, runner) => {
      toast(`Now tutoring with ${runner.label}.`);
    },
    onSettled: () => client.invalidateQueries({ queryKey: appQuery.queryKey }),
  });
}

/** Clears all homework, XP, skills, and reviews. The old homework's cache is unreachable after this. */
export function useRestartSession() {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => api.reset(),
    onSuccess: async () => {
      await client.fetchQuery({ ...appQuery, staleTime: 0 });
      void navigate(paths.home, { replace: true });
      toast("Session restarted.");
    },
  });
}
