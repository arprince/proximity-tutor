// The skill bars. No number is shown: a bar is an estimate, and a percent would claim more precision
// than it has (M5-02). Each bar's fill eases to a new value with a CSS transition. The rail is also
// the key to the question types' colors: each name has its type's square, and its bar fills in it.

import { Progress } from "@/components/ui/progress";
import { TypeSwatch } from "@/components/type-swatch";
import { useAppState, useProblemOnScreen } from "@/hooks/use-route-data";
import { questionType } from "@/lib/type-colors";
import type { AssignmentView } from "@/lib/types";

export function SkillsRail({ skills }: { skills: AssignmentView["skills"] }) {
  const { calibration } = useAppState().progress;
  const current = useProblemOnScreen()?.skill ?? null;
  if (!skills.length) return null;

  return (
    <aside aria-labelledby="skills-heading" className="[grid-area:skills]">
      <h2 id="skills-heading" className="mb-2 text-label font-bold text-pencil-soft">
        Skills
      </h2>
      <ul className="grid gap-3.5">
        {skills.map((skill) => {
          const type = questionType(skills, skill.id);
          const fill = skill.percent >= 100 ? "bg-solved" : type ? "bg-(--type)" : "";
          return (
            <li
              key={skill.id}
              data-type={type?.slot}
              aria-current={skill.id === current ? "true" : undefined}
              className="border-l-[3px] border-transparent pl-2.5 aria-[current=true]:border-ink"
            >
              <div className="flex items-baseline gap-2 text-label leading-[1.35]">
                {type && <TypeSwatch slot={type.slot} className="translate-y-px" />}
                {skill.label}
              </div>
              <Progress value={skill.percent} aria-label={`${skill.label} mastery`} className="mt-[5px]" indicatorClassName={fill} />
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-sm text-pencil-soft">
        {calibration.total ? `Your confidence matched your work ${calibration.calibrated} of ${calibration.total} times.` : "Rate your confidence on each attempt to see how well it matches your work."}
      </p>
    </aside>
  );
}
