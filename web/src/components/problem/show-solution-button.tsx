import { useProblemMove } from "@/api/mutations";
import { Button } from "@/components/ui/button";
import type { ProblemView } from "@/lib/types";

/** The one way to see a full solution: the learner asks for it. */
export function ShowSolutionButton({ view }: { view: ProblemView }) {
  const { send, pending } = useProblemMove(view);
  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending !== null}
      onClick={() => {
        send({ kind: "reveal" });
      }}
    >
      Show Solution
    </Button>
  );
}
