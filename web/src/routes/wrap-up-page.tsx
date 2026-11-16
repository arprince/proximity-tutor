// The end of a homework: XP earned first, then the goal, calibration, and a reflection.

import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { useCheckOwnGoal, useReflect } from "@/api/mutations";
import { summaryQuery } from "@/api/queries";
import { ConfettiBurst } from "@/components/celebrations";
import { CriteriaList } from "@/components/criteria-list";
import type { CriterionLine } from "@/components/criteria-list";
import { Thinking } from "@/components/problem/thinking";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { XP_PILL, XpSource } from "@/components/xp";
import { useCountUp } from "@/hooks/use-count-up";
import { useHomework, useHomeworkId } from "@/hooks/use-route-data";
import { paths } from "@/lib/paths";
import type { AssignmentSummary, ReflectionPart } from "@/lib/types";
import { cn } from "@/lib/utils";

function XpEarned({ xp }: { xp: number }) {
  const shown = useCountUp(xp, { from: 0, durationMs: 1000, delay: 200 });
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <span className={cn(XP_PILL, "px-7 py-2 text-5xl tabular-nums shadow-[0_8px_24px_rgb(227_169_25/0.35)]")}>{`+${shown} XP`}</span>
      <span className="text-pencil-soft">earned in this homework</span>
    </div>
  );
}

const BIG = "text-2xl font-semibold";

function Result({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b py-3.5 md:grid-cols-[9em_1fr] md:gap-4">
      <dt className="pt-1 text-pencil-soft">{label}</dt>
      <dd className="grid justify-items-start gap-1.5">{children}</dd>
    </div>
  );
}

/** Reached, incomplete (with where they stand), or, for a goal the learner wrote, their own check. */
function GoalResult({ homeworkId, goal }: { homeworkId: string; goal: AssignmentSummary["goal"] }) {
  const checkOwnGoal = useCheckOwnGoal(homeworkId);
  if (!goal) {
    return (
      <>
        <strong className={BIG}>None set</strong>
        <span>Set a goal on your next homework to plan your work.</span>
      </>
    );
  }
  if (goal.status === "met") {
    return (
      <>
        <strong className={cn(BIG, "text-solved")}>
          <span className="text-highlight">★ </span>
          Reached
        </strong>
        <span>{`${goal.text}. +${goal.xp} XP`}</span>
      </>
    );
  }
  if (goal.tracked) {
    return (
      <>
        <strong className={BIG}>Incomplete</strong>
        <span>{`${goal.text}. ${goal.progress}`}</span>
      </>
    );
  }
  if (goal.status === "not_met") {
    return (
      <>
        <strong className={BIG}>Incomplete</strong>
        <span>{goal.text}</span>
      </>
    );
  }
  return (
    <>
      <span>{`${goal.text}. Did you reach it?`}</span>
      <span className="flex flex-wrap items-center gap-2.5">
        <Button
          disabled={checkOwnGoal.isPending}
          onClick={() => {
            checkOwnGoal.mutate(true);
          }}
        >
          Yes, I reached it
        </Button>
        <Button
          variant="outline"
          disabled={checkOwnGoal.isPending}
          onClick={() => {
            checkOwnGoal.mutate(false);
          }}
        >
          Incomplete
        </Button>
      </span>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <>
      <dt className="text-pencil-soft">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </>
  );
}

/** What each part of a reflection asks for: Zimmerman's self-reflection phase, in the learner's words. */
const PART_LABELS: Record<ReflectionPart, string> = {
  specific: "Points to something specific in this homework",
  cause: "Says what made the difference: something you did",
  plan: "Says what you'll do next time",
};

/** The standard before the first reflection; after it, the latest grade, with parts an earlier one earned still counted. */
function reflectionLines(summary: AssignmentSummary): CriterionLine[] {
  const { reflection } = summary;
  return summary.reflectionParts.map(({ part, xp, earned }) => ({
    key: part,
    label: PART_LABELS[part],
    xp,
    state: reflection?.graded ? (reflection.grade[part] || earned ? "met" : "missed") : "open",
  }));
}

function Reflection({ homeworkId, summary }: { homeworkId: string; summary: AssignmentSummary }) {
  const reflect = useReflect(homeworkId);
  const [text, setText] = useState(summary.reflection?.text ?? "");
  const { reflection } = summary;
  const complete = summary.reflectionParts.every((p) => p.earned);

  const save = (e: FormEvent): void => {
    e.preventDefault();
    if (!text.trim()) {
      toast("Write a sentence or two first.");
      return;
    }
    reflect.mutate(text);
  };

  return (
    <form onSubmit={save} className="grid gap-2.5">
      <Label htmlFor="reflection" className="text-base leading-normal font-bold">
        {summary.goal ? "Looking back at your goal: how did it go, what made the difference, and what will you do next time?" : "How did it go, what made the difference, and what will you do next time?"}
      </Label>
      <CriteriaList label={reflection?.graded ? "How your reflection was graded" : "What a reflection earns"} lines={reflectionLines(summary)} />
      {reflection?.graded && reflection.feedback && (
        <p className="rounded-r-md border-l-[3px] border-ink bg-ink-wash px-3.5 py-2.5 text-ink">{reflection.feedback}</p>
      )}
      <Textarea
        id="reflection"
        rows={4}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
        placeholder="For example: expanding the square carefully was the key; next time I'll check each step before asking for a hint."
        className="min-h-28 resize-y px-3 py-2.5"
      />
      {reflect.isPending ? (
        <Thinking label="Reading Your Reflection" />
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          <XpSource earned={reflect.data?.earned ?? 0}>
            <Button type="submit">{reflection ? "Revise reflection" : "Send reflection"}</Button>
          </XpSource>
          <Button variant="outline" asChild>
            <Link to={paths.homework(homeworkId)}>Back to problems</Link>
          </Button>
        </div>
      )}
      {reflection && !complete && <p className="text-sm text-pencil-soft">Revise it to earn the parts you missed.</p>}
    </form>
  );
}

export function WrapUpPage() {
  const homeworkId = useHomeworkId();
  const { data: s } = useSuspenseQuery(summaryQuery(homeworkId));
  const { progress } = useHomework();
  const c = s.calibration;
  return (
    <section className="grid max-w-[60ch] gap-4 pt-2">
      {/* Finishing a homework is worth confetti; a look at the wrap-up halfway through isn't. */}
      {progress.done === progress.total && <ConfettiBurst />}
      <h1 className="text-3xl font-semibold">{`Wrapping up ${s.title}`}</h1>
      <XpEarned xp={s.xp} />
      <dl className="border-t-2 border-pencil">
        <Result label="Your goal">
          <GoalResult homeworkId={homeworkId} goal={s.goal} />
        </Result>
        <Result label="Confidence">
          <strong className={BIG}>{c.total ? `${c.calibrated} of ${c.total}` : "Not rated"}</strong>
          <span>{c.total ? "times your confidence matched your work." : "Rate how sure you are on each attempt to see how well it matches your work."}</span>
          {s.skillConfidence && (
            <span>{`Across the Confidence Checks, your confidence rose on ${s.skillConfidence.rose} of ${s.skillConfidence.total} question types and matched your work on ${s.skillConfidence.matched} of ${s.skillConfidence.total}.`}</span>
          )}
        </Result>
      </dl>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 border-b py-3">
        <Stat label="Problems finished" value={`${s.finished} of ${s.problems}`} />
        <Stat label="Solved without hints" value={s.solvedIndependently} />
        <Stat label="Hints used" value={s.hintsUsed} />
        {s.checks.total > 0 && <Stat label="Transfer Checks passed" value={`${s.checks.passed} of ${s.checks.total}`} />}
        {s.explanations.sent > 0 && <Stat label="Explanations that say why" value={`${s.explanations.connected} of ${s.explanations.sent}`} />}
        {s.explanations.beyond > 0 && <Stat label="Explanations that go beyond the problem" value={`${s.explanations.beyond} of ${s.explanations.sent}`} />}
        {s.reviews.total > 0 && <Stat label="Reviews right" value={`${s.reviews.right} of ${s.reviews.total}`} />}
        {s.discussions > 0 && <Stat label="Discussion questions (not scored)" value={s.discussions} />}
      </dl>
      <p className="font-bold">{s.next}</p>
      <Reflection key={homeworkId} homeworkId={homeworkId} summary={s} />
    </section>
  );
}
