import { useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate } from "react-router";
import { toast } from "sonner";
import { useSetGoal } from "@/api/mutations";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useAppState, useHomework } from "@/hooks/use-route-data";
import { skipGoal } from "@/lib/goal-skips";
import { paths } from "@/lib/paths";
import type { GoalId } from "@/lib/types";

/** The goal a learner picks before starting a homework. Once it's set, the homework takes over. */
export function GoalPage() {
  const homework = useHomework();
  const { goals } = useAppState();
  const setGoal = useSetGoal(homework.id);
  const [choice, setChoice] = useState<GoalId | null>(goals[0]?.id ?? null);
  const choose = (value: string): void => {
    setChoice(goals.find((g) => g.id === value)?.id ?? null);
  };

  if (homework.goal) return <Navigate to={paths.homework(homework.id)} replace />;

  const save = (e: FormEvent): void => {
    e.preventDefault();
    if (choice) setGoal.mutate({ kind: choice });
    else toast("Pick one of the goals.");
  };

  return (
    <form onSubmit={save} className="grid max-w-[60ch] gap-4 pt-2">
      <h1 className="text-3xl font-semibold">{`What's your goal for ${homework.title}?`}</h1>
      <p>Choosing a goal helps you plan your work. Reaching it earns 50 XP.</p>
      <RadioGroup aria-labelledby="goal-legend" value={choice ?? ""} onValueChange={choose} className="gap-2">
        <span id="goal-legend" className="mb-1 text-label text-pencil-soft">
          Pick one
        </span>
        {goals.map((goal) => (
          <Label key={goal.id} className="gap-2.5 text-base leading-normal font-normal">
            <RadioGroupItem value={goal.id} />
            {goal.label}
          </Label>
        ))}
      </RadioGroup>
      <p className="text-sm text-pencil-soft">The tutor checks your goal as you work and tells you the moment you reach it.</p>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="submit" disabled={setGoal.isPending}>
          Set goal
        </Button>
        <Button variant="outline" asChild>
          <Link
            to={paths.homework(homework.id)}
            replace
            onClick={() => {
              skipGoal(homework.id);
            }}
          >
            Skip for now
          </Link>
        </Button>
      </div>
    </form>
  );
}
