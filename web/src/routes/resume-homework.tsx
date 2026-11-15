import { Navigate } from "react-router";
import { useHomework } from "@/hooks/use-route-data";
import { goalWasSkipped } from "@/lib/goal-skips";
import { nextStep } from "@/lib/homework";
import { paths, stepPath } from "@/lib/paths";

/** Picks up where the learner left off. A goal they set themselves comes before the first problem. */
export function ResumeHomework() {
  const homework = useHomework();
  const scored = homework.problems.some((p) => p.kind === "homework");
  if (scored && !homework.goal && !goalWasSkipped(homework.id)) return <Navigate to={paths.goal(homework.id)} replace />;
  return <Navigate to={stepPath(homework.id, nextStep(homework))} replace />;
}
