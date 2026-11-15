// What shows under a finished problem, Transfer Check, or review: how it went and what's next.

import { Link } from "react-router";
import { ShowSolutionButton } from "@/components/problem/show-solution-button";
import { Button } from "@/components/ui/button";
import { useHomework } from "@/hooks/use-route-data";
import { nextStep } from "@/lib/homework";
import { stepPath } from "@/lib/paths";
import type { ProblemView } from "@/lib/types";

interface Outcome {
  /** A heading worth showing, or null for none. */
  title: string | null;
  text: string | null;
  solution: boolean;
}

function problemOutcome(v: ProblemView): Outcome {
  if (v.kind === "discussion") return { title: "Marked as done", text: "This one wasn't scored, so it doesn't change your XP or skills.", solution: false };
  if (v.kind === "check") {
    const passed = v.outcome === "solo";
    return {
      title: passed ? "Transfer Check passed" : "Transfer Check finished",
      text: passed
        ? `You solved a new ${v.skillLabel} problem with no help, so your skill went up.`
        : `This one didn't click yet. ${v.revealAvailable ? "Show Solution walks you through it." : "Try another problem of this type before your next session."}`,
      solution: v.revealAvailable,
    };
  }
  // Problems finished before Transfer Checks moved into the list still record their old check.
  const legacy = { none: null, passed: "You passed its Transfer Check too.", missed: "Its Transfer Check didn't click yet." }[v.legacyCheck];
  // A solve with help gets no heading: asking for help is never marked against the learner (M1-05).
  // The next-step button already says when a Transfer Check is next.
  return { title: v.outcome === "solo" ? "Solved on your own" : null, text: legacy, solution: false };
}

function reviewOutcome(v: ProblemView): Outcome {
  const gotIt = v.outcome === "solo";
  return {
    title: gotIt ? "Review done: still got it" : "Review done",
    text: gotIt
      ? "You pulled it from memory after working on other things. That's what makes it stick."
      : v.revealAvailable ? "Show Solution walks you through it." : "Read the solution above, then try the next one fresh.",
    solution: v.revealAvailable,
  };
}

export function ProblemDone({ view }: { view: ProblemView }) {
  const homework = useHomework();
  const { title, text, solution } = view.kind === "review" ? reviewOutcome(view) : problemOutcome(view);
  const next = nextStep(homework, view.id);
  return (
    <section className="grid gap-3 py-4">
      {title && <h2 className="text-xl font-bold">{title}</h2>}
      {text && <p>{text}</p>}
      <div className="flex flex-wrap items-center gap-2.5">
        <Button asChild>
          <Link to={stepPath(homework.id, next)}>{next.label}</Link>
        </Button>
        {solution && <ShowSolutionButton view={view} />}
      </div>
    </section>
  );
}
