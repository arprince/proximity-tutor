import { useSuspenseQuery } from "@tanstack/react-query";
import { Suspense } from "react";
import { Navigate } from "react-router";
import type { VariantKind } from "@/api/client";
import { variantQuery } from "@/api/queries";
import { Thinking } from "@/components/problem/thinking";
import { useHomeworkId, useRouteParam } from "@/hooks/use-route-data";
import { paths } from "@/lib/paths";

const WRITING: Record<VariantKind, string> = {
  check: "Writing Your Transfer Check",
  review: "Writing a Review Problem",
};

function OpenVariant({ kind, skill }: { kind: VariantKind; skill: string }) {
  const homeworkId = useHomeworkId();
  const { data: problemId } = useSuspenseQuery(variantQuery(homeworkId, kind, skill));
  return <Navigate to={paths.problem(homeworkId, problemId)} replace />;
}

/** Opens a Transfer Check or review, which the tutor may need to write first. */
export function StartVariant({ kind }: { kind: VariantKind }) {
  const skill = useRouteParam("skill");
  return (
    <Suspense key={`${kind}:${skill}`} fallback={<Thinking label={WRITING[kind]} className="mt-8" />}>
      <OpenVariant kind={kind} skill={skill} />
    </Suspense>
  );
}
