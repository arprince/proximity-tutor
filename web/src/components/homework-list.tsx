// Every problem, Transfer Check, and Confidence Check in order. Each row links to its screen, and a
// row with nowhere to go yet isn't a link at all. A row of one question type has that type's color
// down its left edge, matching the type's square and bar in the skills rail.

import { useIsFetching } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { problemQuery, variantQuery } from "@/api/queries";
import { MathText } from "@/components/math-text";
import { Badge } from "@/components/ui/badge";
import { listItems } from "@/lib/homework";
import type { ReviewItem } from "@/lib/homework";
import { goalWasSkipped } from "@/lib/goal-skips";
import { paths } from "@/lib/paths";
import { questionType } from "@/lib/type-colors";
import type { TypeSlot } from "@/lib/type-colors";
import { assertNever } from "@/lib/types";
import type { AssignmentView, CheckSlot, ConfidenceStage, ConfidenceView, Phase, ProblemSummary, SkillBar } from "@/lib/types";
import { cn } from "@/lib/utils";

type MarkTone = "problem" | "discussion" | "goal" | "check" | "review" | "confidence" | "wrapUp" | "wrapUpReady";

const MARK_TONES: Record<MarkTone, string> = {
  problem: "",
  discussion: "border-dashed",
  goal: "border-ink text-xs text-ink",
  // A Transfer Check or review wears its question type's color (blue when the type isn't listed).
  check: "border-(--type) text-[10px] tracking-[0.02em] text-(--type)",
  review: "border-(--type) text-xs text-(--type)",
  confidence: "border-ink text-xs text-ink",
  // Blue like the goal and Confidence Checks: the steps around the work, not of any one type.
  wrapUp: "border-ink text-sm text-ink",
  wrapUpReady: "border-ink bg-ink text-sm text-surface",
};

const ROW = "relative grid w-full grid-cols-[28px_1fr] items-start gap-2 rounded-md border border-transparent p-2 text-left text-label";

function Spinner() {
  return <span aria-hidden="true" className="absolute -inset-1 animate-spin rounded-full border-2 border-transparent border-t-ink border-r-ink motion-reduce:animate-none" />;
}

/** Where a row leads. A row that can't be opened says whether it's still to come (dimmed) or over. */
type RowLink = { to: string } | { to: null; locked: boolean };

type ListRowProps = RowLink & {
  tone: MarkTone;
  /** The question type's color, shown as a stripe down the row's left edge; null for a row of no one type. */
  slot: TypeSlot | null;
  mark: string;
  markLabel: string;
  text: string;
  /** A status chip, if the row has one. */
  chip: string | null;
  done: boolean;
  loading?: boolean;
  children?: ReactNode;
};

/** One line of the homework list: a marked circle, its text, an optional status chip. */
function ListRow({ tone, slot, mark, markLabel, text, chip, done, loading = false, children, ...link }: ListRowProps) {
  const special = tone !== "problem" && tone !== "discussion";
  const content = (
    <>
      {slot && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-(--type)" />}
      <span className={cn("relative grid size-6 place-items-center rounded-full border-[1.5px] border-pencil-soft text-caption font-bold", MARK_TONES[tone], done && "border-solved bg-solved text-surface")}>
        <span aria-hidden="true">{mark}</span>
        <span className="sr-only">{markLabel}</span>
        {loading && <Spinner />}
      </span>
      <span className="grid min-w-0 justify-items-start gap-1">
        <span className={cn("line-clamp-2", special && "font-semibold")}>
          <MathText text={text} />
        </span>
        {chip && (
          <Badge variant="outline" className="border-dashed border-pencil-soft text-xs font-bold text-pencil-soft">
            {chip}
          </Badge>
        )}
      </span>
    </>
  );
  return (
    <li>
      {link.to === null ? (
        <div data-type={slot ?? undefined} className={cn(ROW, link.locked && "cursor-not-allowed opacity-55")}>
          {content}
        </div>
      ) : (
        <NavLink to={link.to} data-type={slot ?? undefined} className={cn(ROW, "hover:bg-surface aria-[current=page]:border-rule aria-[current=page]:bg-surface")}>
          {content}
        </NavLink>
      )}
      {children}
    </li>
  );
}

const STEPS: readonly { phase: Phase; label: string }[] = [
  { phase: "attempt", label: "Solve" },
  { phase: "explain", label: "Explain" },
];

/** A problem's steps, shown once it asks for an explanation: only a mistake on the way does. */
function Steps({ phase }: { phase: Phase }) {
  const at = STEPS.findIndex((step) => step.phase === phase);
  return (
    <ol aria-label="Steps for this problem" className="mt-0.5 mb-1.5 ml-10 flex flex-wrap gap-y-1 text-caption text-pencil-soft">
      {STEPS.map((step, i) => (
        <li key={step.phase} aria-current={i === at ? "step" : undefined} className={cn("flex items-center whitespace-pre", i < at && "text-solved", i === at && "font-bold text-ink")}>
          {i > 0 && <span className="mx-1 font-bold text-pencil-soft">·</span>}
          {i < at ? `${step.label} ✓` : step.label}
        </li>
      ))}
    </ol>
  );
}

function ProblemRow({ homeworkId, skills, problem: p }: { homeworkId: string; skills: SkillBar[]; problem: ProblemSummary }) {
  const to = paths.problem(homeworkId, p.id);
  const loading = useIsFetching({ queryKey: problemQuery(p.id).queryKey }) > 0;
  const done = p.phase === "done";
  const discussion = p.kind === "discussion";
  // A discussion question isn't scored, so it belongs to no question type.
  const type = discussion ? null : questionType(skills, p.skill);
  return (
    <ListRow
      tone={discussion ? "discussion" : "problem"}
      slot={type ? type.slot : null}
      mark={String(p.position)}
      markLabel={`Problem ${p.position}${type ? `, ${type.label}` : ""}${done ? ", done" : ""}${discussion ? ", not scored" : ""}`}
      text={p.statement}
      chip={discussion ? "Not scored" : null}
      done={done}
      to={to}
      loading={loading}
    >
      {p.kind === "homework" && p.phase === "explain" && <Steps phase={p.phase} />}
    </ListRow>
  );
}

/**
 * A Transfer Check as its own line in the list, marked "TC", so the learner sees it coming. It
 * opens once every problem of its type is done, so it tests the type after a little delay.
 */
/** A row's status chip and link. An open row needs no chip: it simply isn't dimmed. */
type RowState = RowLink & { chip: string | null };

function checkRow(homeworkId: string, c: CheckSlot): RowState {
  switch (c.status) {
    case "locked":
      return { chip: `Opens after problem ${c.afterPosition}`, to: null, locked: true };
    case "open":
      return { chip: null, to: paths.check(homeworkId, c.skill) };
    case "inProgress":
      return { chip: "In progress", to: paths.problem(homeworkId, c.problemId) };
    case "done": {
      const chip = c.passed ? "Passed" : "Finished";
      return c.problemId ? { chip, to: paths.problem(homeworkId, c.problemId) } : { chip, to: null, locked: false };
    }
    default:
      return assertNever(c);
  }
}

function CheckRow({ homeworkId, skills, check: c }: { homeworkId: string; skills: SkillBar[]; check: CheckSlot }) {
  const loading = useIsFetching({ queryKey: variantQuery(homeworkId, "check", c.skill).queryKey }) > 0;
  const row = checkRow(homeworkId, c);
  const type = questionType(skills, c.skill);
  return (
    <ListRow
      tone="check"
      slot={type ? type.slot : null}
      mark="TC"
      markLabel={`Transfer Check on ${c.label}, ${(row.chip ?? "ready").toLowerCase()}`}
      text={`Transfer Check: ${c.label}`}
      done={c.status === "done"}
      loading={loading}
      {...row}
    />
  );
}

/**
 * A Confidence Check as its own line, marked "C": a prediction before the work and a self-check
 * after it. Its place in the list says which one it is; screen readers get that spelled out.
 */
function reviewRow(homeworkId: string, r: ReviewItem): RowState {
  switch (r.status) {
    case "due":
      return { chip: null, to: paths.review(homeworkId, r.skill) };
    case "inProgress":
      return { chip: "In progress", to: paths.review(homeworkId, r.skill) };
    case "upcoming":
      return { chip: `Opens after problem ${r.afterPosition}`, to: null, locked: true };
    default:
      return assertNever(r);
  }
}

/**
 * A review as its own line, marked "R", placed where it comes due: a question type comes back
 * after a few problems of other types (spacing and interleaving, M1-06, M7-01).
 */
function ReviewRow({ homeworkId, skills, review }: { homeworkId: string; skills: SkillBar[]; review: ReviewItem }) {
  const loading = useIsFetching({ queryKey: variantQuery(homeworkId, "review", review.skill).queryKey }) > 0;
  const row = reviewRow(homeworkId, review);
  const type = questionType(skills, review.skill);
  return (
    <ListRow
      tone="review"
      slot={type ? type.slot : null}
      mark="R"
      markLabel={`Review of ${review.label}, ${(row.chip ?? "ready").toLowerCase()}`}
      text={`Review: ${review.label}`}
      done={false}
      loading={loading}
      {...row}
    />
  );
}

function confidenceRow(homeworkId: string, stage: ConfidenceStage, c: ConfidenceView): RowState {
  const { status } = c[stage];
  switch (status) {
    case "done":
      return { chip: "Done", to: paths.confidence(homeworkId, stage) };
    case "open":
      return { chip: null, to: paths.confidence(homeworkId, stage) };
    case "skipped":
      return { chip: "Skipped", to: null, locked: true };
    case "locked":
      return { chip: `Opens after problem ${c.lastPosition}`, to: null, locked: true };
    default:
      return assertNever(status);
  }
}

function ConfidenceRow({ homeworkId, stage, confidence }: { homeworkId: string; stage: ConfidenceStage; confidence: ConfidenceView }) {
  const row = confidenceRow(homeworkId, stage, confidence);
  return (
    <ListRow
      tone="confidence"
      slot={null}
      mark="C"
      markLabel={`Confidence Check at the ${stage}, ${(row.chip ?? "ready").toLowerCase()}`}
      text="Confidence Check"
      done={confidence[stage].status === "done"}
      {...row}
    />
  );
}

/**
 * The first line, marked "G": the goal for this homework. Before one is set it leads to the goal
 * page; once set it shows the goal, done when reached (Zimmerman's forethought step, M1-08).
 */
function GoalRow({ homework }: { homework: AssignmentView }) {
  const { goal } = homework;
  if (!goal) {
    const skipped = goalWasSkipped(homework.id);
    return (
      <ListRow
        tone="goal"
        slot={null}
        mark="G"
        markLabel={skipped ? "Goal, skipped" : "Goal, not set"}
        text="Set a goal"
        chip={skipped ? "Skipped" : null}
        done={false}
        to={paths.goal(homework.id)}
      />
    );
  }
  const reached = goal.status === "met";
  return (
    <ListRow
      tone="goal"
      slot={null}
      mark="G"
      markLabel={reached ? "Goal, reached" : "Goal"}
      text={goal.text}
      chip={reached ? "Reached" : goal.status === "not_met" ? "Incomplete" : null}
      done={reached}
      to={null}
      locked={false}
    />
  );
}

/** The last line: the wrap-up, always open, and lit up once everything above it is done. */
function WrapUpRow({ homework }: { homework: AssignmentView }) {
  const ready = homework.progress.done === homework.progress.total;
  return (
    <ListRow
      tone={ready ? "wrapUpReady" : "wrapUp"}
      slot={null}
      mark="★"
      markLabel={ready ? "Wrap-up, everything is done" : "Wrap-up"}
      text="Wrap up this homework"
      chip={null}
      done={false}
      to={paths.wrapUp(homework.id)}
    />
  );
}

export function HomeworkList({ homework }: { homework: AssignmentView }) {
  const { id, skills } = homework;
  // Discussion questions alone have nothing a goal could track.
  const scored = homework.goal !== null || homework.problems.some((p) => p.kind === "homework");
  return (
    <ol className="grid gap-1">
      {scored && <GoalRow homework={homework} />}
      {listItems(homework).map((item) => {
        switch (item.kind) {
          case "problem":
            return <ProblemRow key={item.problem.id} homeworkId={id} skills={skills} problem={item.problem} />;
          case "check":
            return <CheckRow key={`check:${item.check.skill}`} homeworkId={id} skills={skills} check={item.check} />;
          case "review":
            return <ReviewRow key={`review:${item.review.skill}`} homeworkId={id} skills={skills} review={item.review} />;
          case "confidence":
            return <ConfidenceRow key={`confidence:${item.stage}`} homeworkId={id} stage={item.stage} confidence={item.confidence} />;
          default:
            return assertNever(item);
        }
      })}
      <WrapUpRow homework={homework} />
    </ol>
  );
}
