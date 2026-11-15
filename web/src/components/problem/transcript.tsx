// A problem's conversation so far. Whatever arrives after it opens is new, and only that animates.

import { CheckIcon } from "lucide-react";
import { useState } from "react";
import { CriteriaList } from "@/components/criteria-list";
import { MathText } from "@/components/math-text";
import { XpChip } from "@/components/xp";
import { assertNever } from "@/lib/types";
import type { Criterion, CriterionResult, NoteTag, TranscriptEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

const NOTE_LABELS: Record<NoteTag, string> = { hint: "Hint", solution: "Solution", notQuite: "Not Quite" };

/** What each part of an explanation's grade asks for, in the learner's words. */
const CRITERION_LABELS: Record<Criterion, string> = {
  engaged: "A real try at explaining it",
  sound: "The math is right",
  connected: "Says why the method works",
};

const MARGIN = "ml-3 md:ml-8";

function TutorNote({ text, tag }: { text: string; tag: NoteTag | null }) {
  const notQuite = tag === "notQuite";
  return (
    // Keeps the tutor's line breaks: solutions and worked examples are written one step per line.
    <li className={cn(MARGIN, "rounded-r-md border-l-[3px] border-ink bg-ink-wash px-3.5 py-2.5 whitespace-pre-line text-ink", notQuite && "border-not-quite")}>
      {tag && <span className={cn("mb-0.5 block text-sm font-bold", notQuite && "text-not-quite")}>{NOTE_LABELS[tag]}</span>}
      <MathText text={text} />
    </li>
  );
}

/** A correct answer gets no commentary, just this. */
function CorrectBadge({ text, isNew }: { text: string; isNew: boolean }) {
  return (
    <li className={MARGIN}>
      <span className={cn("inline-flex items-center gap-2 rounded-md bg-solved py-[9px] pr-5 pl-3.5 text-lg font-bold text-surface", isNew && "animate-correct-pop motion-reduce:animate-none")}>
        <CheckIcon aria-hidden="true" className="size-5" strokeWidth={3} />
        {text}
      </span>
    </li>
  );
}

function WorkEntry({ text, xp, isNew }: { text: string; xp: number; isNew: boolean }) {
  return (
    <li className="pl-0.5 whitespace-pre-wrap">
      <span className="block text-caption text-pencil-soft">Your work</span>
      {text}
      {xp > 0 && (
        <span className="ml-2">
          <XpChip amount={xp} pop={isNew} />
        </span>
      )}
    </li>
  );
}

/**
 * How an explanation was graded, part by part, so XP for taking part never reads as XP for
 * understanding. Each part pays its own amount, and the ones not met show what's left to reach.
 */
function Grade({ criteria }: { criteria: readonly CriterionResult[] }) {
  return (
    <li className={MARGIN}>
      <CriteriaList
        label="How your explanation was graded"
        lines={criteria.map(({ criterion, met, xp }) => ({ key: criterion, label: CRITERION_LABELS[criterion], xp, state: met ? "met" : "missed" }))}
      />
    </li>
  );
}

function Entry({ entry, isNew }: { entry: TranscriptEntry; isNew: boolean }) {
  switch (entry.role) {
    case "tutor":
      return <TutorNote text={entry.text} tag={entry.tag} />;
    case "note":
      return <li className={cn(MARGIN, "text-sm text-pencil-soft")}>{entry.text}</li>;
    case "sureButWrong":
      // Sits under the reply that names the wrong step: the feeling of certainty is what to check.
      return <li className={cn(MARGIN, "rounded-md border border-dashed border-not-quite px-3.5 py-2 text-sm text-not-quite")}>{entry.text}</li>;
    case "grade":
      return <Grade criteria={entry.criteria} />;
    case "problem":
      // A new Transfer Check problem, set like a problem statement inside the transcript.
      return (
        <li className="mt-1.5 grid gap-1 border-t-2 border-pencil pt-3 text-lg">
          <span className="text-caption font-bold text-pencil-soft">Transfer Check: a new problem, no hints</span>
          <span>
            <MathText text={entry.text} />
          </span>
        </li>
      );
    case "correct":
      return <CorrectBadge text={entry.text} isNew={isNew} />;
    case "learner":
      return <WorkEntry text={entry.text} xp={entry.xp} isNew={isNew} />;
    default:
      return assertNever(entry);
  }
}

export function Transcript({ entries }: { entries: readonly TranscriptEntry[] }) {
  const [openedWith] = useState(entries.length);
  return (
    <ol aria-live="polite" className="mb-6 grid max-w-[72ch] gap-3.5">
      {entries.map((entry, i) => (
        <Entry key={i} entry={entry} isNew={i >= openedWith} />
      ))}
    </ol>
  );
}
