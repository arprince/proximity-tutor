import { useSuspenseQuery } from "@tanstack/react-query";
import { Suspense } from "react";
import type { MoveKind } from "@/api/client";
import { useProblemMove } from "@/api/mutations";
import { problemQuery } from "@/api/queries";
import { MathText } from "@/components/math-text";
import { Notice } from "@/components/notice";
import { Composer } from "@/components/problem/composer";
import { Thinking } from "@/components/problem/thinking";
import { Transcript } from "@/components/problem/transcript";
import { Badge } from "@/components/ui/badge";
import { useHomework, useRouteParam } from "@/hooks/use-route-data";
import type { ProblemView } from "@/lib/types";

const THINKING: Record<MoveKind, string> = {
  attempt: "Checking Your Work",
  transfer: "Checking Your Work",
  hint: "Writing a Hint",
  reveal: "Writing the Solution",
  explain: "Reading Your Explanation",
  discuss: "Reading Your Thinking",
  "skip-explanation": "Working",
  "skip-transfer": "Working",
  "finish-discussion": "Working",
};

function where(view: ProblemView, total: number): string {
  switch (view.kind) {
    case "review":
      return "Review";
    case "check":
      return "Transfer Check";
    default:
      return `Problem ${view.position} of ${total}`;
  }
}

function Problem({ problemId }: { problemId: string }) {
  const { data: view } = useSuspenseQuery(problemQuery(problemId));
  const homework = useHomework();
  const { pending } = useProblemMove(view);
  const discussion = view.kind === "discussion";
  return (
    <>
      <div className="mb-2.5 flex items-baseline gap-3 text-label text-pencil-soft">
        <span>{where(view, homework.problems.length)}</span>
        <Badge variant="outline" className="bg-surface px-2.5 text-label font-normal text-pencil-soft">
          {discussion ? "Not scored" : view.skillLabel}
        </Badge>
      </div>
      <p className="mb-5 max-w-[68ch] border-b-2 border-pencil pb-5 text-lg leading-normal md:text-xl md:leading-normal">
        <MathText text={view.statement} />
      </p>
      {discussion && (
        <Notice className="mb-5">
          This question doesn't have one right answer, so it isn't part of the game: no XP, skill, or Transfer Check. The tutor will still ask questions to help you think it through.
        </Notice>
      )}
      <Transcript entries={view.transcript} />
      {pending && <Thinking label={THINKING[pending.kind]} className="mb-5 ml-3 md:ml-8" />}
      <Composer view={view} />
    </>
  );
}

export function ProblemPage() {
  const problemId = useRouteParam("problemId");
  return (
    // A new boundary per problem, so a problem still loading shows the note instead of the last one.
    <Suspense key={problemId} fallback={<Thinking label="Preparing This Problem" className="mt-8" />}>
      <Problem problemId={problemId} />
    </Suspense>
  );
}
