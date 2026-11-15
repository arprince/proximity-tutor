// The skill bars. No number is shown: a bar is an estimate, and a percent would claim more precision
// than it has (M5-02). Each bar's fill eases to a new value with a CSS transition.

import { useQuery } from "@tanstack/react-query";
import { useMatch } from "react-router";
import { problemQuery } from "@/api/queries";
import { Progress } from "@/components/ui/progress";
import { useAppState } from "@/hooks/use-route-data";
import { PROBLEM_ROUTE } from "@/lib/paths";
import type { AssignmentView } from "@/lib/types";

/** The skill of the problem on screen. It only reads what the problem page has loaded. */
function useCurrentSkill(): string | null {
  const problemId = useMatch(PROBLEM_ROUTE)?.params.problemId ?? "";
  const { data: problem } = useQuery({ ...problemQuery(problemId), enabled: false });
  return problem?.skill ?? null;
}

export function SkillsRail({ skills }: { skills: AssignmentView["skills"] }) {
  const { calibration } = useAppState().progress;
  const current = useCurrentSkill();
  if (!skills.length) return null;

  return (
    <aside aria-labelledby="skills-heading" className="[grid-area:skills]">
      <h2 id="skills-heading" className="mb-2 text-label font-bold text-pencil-soft">
        Skills
      </h2>
      <ul className="grid gap-3.5">
        {skills.map((skill) => (
          <li
            key={skill.id}
            aria-current={skill.id === current ? "true" : undefined}
            className="border-l-[3px] border-transparent pl-2.5 aria-[current=true]:border-ink"
          >
            <div className="text-label leading-[1.35]">{skill.label}</div>
            <Progress value={skill.percent} aria-label={`${skill.label} mastery`} className="mt-[5px]" indicatorClassName={skill.percent >= 100 ? "bg-solved" : ""} />
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-pencil-soft">
        {calibration.total ? `Your confidence matched your work ${calibration.calibrated} of ${calibration.total} times.` : "Rate your confidence on each attempt to see how well it matches your work."}
      </p>
    </aside>
  );
}
