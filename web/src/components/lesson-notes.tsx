// Lesson notes: a short teaching summary of each question type in the homework, closed until the
// learner opens it. Teaching and context only: the tutor writes them without solving anything, and
// the server leaves out any line that states a result from this homework's solutions. They're put
// away during a Transfer Check or a review, which show what the learner can do on their own.

import { useQuery } from "@tanstack/react-query";
import { BookOpenIcon, ChevronDownIcon } from "lucide-react";
import { useId, useState } from "react";
import { useMatch } from "react-router";
import { lessonQuery } from "@/api/queries";
import { MathText } from "@/components/math-text";
import { Thinking } from "@/components/problem/thinking";
import { TypeSwatch } from "@/components/type-swatch";
import { Button } from "@/components/ui/button";
import { useHomeworkId, useProblemOnScreen } from "@/hooks/use-route-data";
import { CHECK_ROUTE, REVIEW_ROUTE } from "@/lib/paths";
import { questionType } from "@/lib/type-colors";
import type { LessonPart, LessonView, SkillBar } from "@/lib/types";
import { cn } from "@/lib/utils";

const HEADINGS: Record<LessonPart, string> = {
  builds: "Start from what you know",
  idea: "The big idea",
  spot: "How to spot one",
  rules: "Rules to know",
  pitfalls: "Watch out for",
  transfer: "Where else it applies",
};

/** These parts read as a short paragraph; the rest are lists. */
const PROSE: ReadonlySet<LessonPart> = new Set(["builds", "idea", "transfer"]);

const PUT_AWAY = {
  check: "Notes are put away during a Transfer Check, so it shows what you can do on your own.",
  review: "Notes are put away during a review. Pulling it from memory is what makes it stick.",
} as const;

/** A Transfer Check or review on screen, or being written. */
function usePutAway(): keyof typeof PUT_AWAY | null {
  const problem = useProblemOnScreen();
  const writingCheck = useMatch(CHECK_ROUTE) !== null;
  const writingReview = useMatch(REVIEW_ROUTE) !== null;
  if (writingCheck || problem?.kind === "check") return "check";
  if (writingReview || problem?.kind === "review") return "review";
  return null;
}

function Sections({ lesson }: { lesson: LessonView }) {
  return (
    <div className="grid gap-3.5">
      {lesson.sections.map(({ part, lines }) => (
        <section key={part}>
          <h4 className="text-caption font-bold text-pencil-soft">{HEADINGS[part]}</h4>
          {PROSE.has(part) ? (
            // A paragraph per line, so each idea stands on its own.
            <div className="mt-1 grid gap-1.5">
              {lines.map((line) => (
                <p key={line}>
                  <MathText text={line} />
                </p>
              ))}
            </div>
          ) : (
            <ul className="mt-1 grid list-disc gap-1 pl-4 marker:text-pencil-soft">
              {lines.map((line) => (
                <li key={line}>
                  <MathText text={line} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

/** One question type's notes. The first read has the tutor write them. */
function Notes({ skill }: { skill: string }) {
  const homeworkId = useHomeworkId();
  const { data, error, refetch, isFetching } = useQuery(lessonQuery(homeworkId, skill));
  if (data) return <Sections lesson={data} />;
  if (error) {
    return (
      <div className="grid justify-items-start gap-2">
        <p>{error.message}</p>
        <Button
          variant="outline"
          size="sm"
          disabled={isFetching}
          onClick={() => {
            void refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }
  return <Thinking label="Writing the Notes" />;
}

/** A type's name with its color square, as in the skills rail. */
function TypeName({ skills, skill }: { skills: SkillBar[]; skill: SkillBar }) {
  const type = questionType(skills, skill.id);
  return (
    <span className="flex items-baseline gap-2">
      {type && <TypeSwatch slot={type.slot} className="translate-y-px" />}
      {skill.label}
    </span>
  );
}

/** One type's notes open at a time, starting with the problem on screen's. Only an open one is read. */
function NotesList({ skills, current }: { skills: SkillBar[]; current: string | null }) {
  const baseId = useId();
  const [first] = skills;
  const [shown, setShown] = useState<string | null>(skills.some((s) => s.id === current) ? current : first ? first.id : null);

  if (skills.length === 1 && first) {
    return (
      <section className="grid gap-2">
        <h3 className="font-semibold">
          <TypeName skills={skills} skill={first} />
        </h3>
        <Notes skill={first.id} />
      </section>
    );
  }
  return (
    <ul className="grid gap-1">
      {skills.map((skill) => {
        const open = skill.id === shown;
        const regionId = `${baseId}-${skill.id}`;
        return (
          <li key={skill.id} className="border-t border-rule first:border-t-0">
            <h3>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={regionId}
                onClick={() => {
                  setShown(open ? null : skill.id);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-sm py-2 text-left font-semibold focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <TypeName skills={skills} skill={skill} />
                <ChevronDownIcon aria-hidden="true" className={cn("size-4 shrink-0 text-pencil-soft transition-transform motion-reduce:transition-none", open && "rotate-180")} />
              </button>
            </h3>
            {open && (
              <div id={regionId} className="pb-3">
                <Notes skill={skill.id} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface LessonNotesProps {
  skills: SkillBar[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  className?: string;
}

/** The toggle and, once opened, the notes: a column beside the work on a wide screen, above it otherwise. */
export function LessonNotes({ skills, open, onOpenChange, className = "" }: LessonNotesProps) {
  const putAway = usePutAway();
  const onScreen = useProblemOnScreen();
  const panelId = useId();
  if (!skills.length) return null;

  return (
    <aside
      aria-label="Lesson notes"
      // The padding keeps focus rings inside the scroll box.
      className={cn("-m-1 p-1", open && "wide:sticky wide:top-5 wide:max-h-[calc(100dvh-11rem)] wide:w-[clamp(340px,26vw,420px)] wide:overflow-y-auto", className)}
    >
      <Button
        variant="outline"
        size="sm"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          onOpenChange(!open);
        }}
      >
        <BookOpenIcon aria-hidden="true" />
        {open ? "Hide lesson notes" : "Show lesson notes"}
      </Button>
      {open && (
        <div id={panelId} className="mt-3 grid max-w-[72ch] gap-3 rounded-md border bg-surface px-4 py-3 text-sm leading-relaxed">
          <p className="text-caption text-pencil-soft">Teaching and context for each question type. No answers to your problems.</p>
          {putAway ? (
            <p>{PUT_AWAY[putAway]}</p>
          ) : (
            // A new problem starts on its own type's notes.
            <NotesList key={onScreen ? onScreen.id : "none"} skills={skills} current={onScreen ? onScreen.skill : null} />
          )}
        </div>
      )}
    </aside>
  );
}
