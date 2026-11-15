// The parts a piece of work is graded on, each with the XP it pays. Before grading they show the
// standard to aim for (Sadler: know the standard first, M5-06); after, which were met and which weren't.

import { CheckIcon, DotIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CriterionLine {
  key: string;
  label: string;
  xp: number;
  /** "open" before grading. */
  state: "met" | "missed" | "open";
}

const SPOKEN: Record<CriterionLine["state"], string> = { met: "earned", missed: "not earned", open: "" };

export function CriteriaList({ label, lines }: { label: string; lines: readonly CriterionLine[] }) {
  return (
    <ul aria-label={label} className="grid gap-1 text-sm">
      {lines.map(({ key, label: text, xp, state }) => (
        <li key={key} className={cn("flex items-center gap-2", state === "missed" && "text-pencil-soft")}>
          {state === "met" && <CheckIcon aria-hidden="true" className="size-4 text-solved" strokeWidth={3} />}
          {state === "missed" && <XIcon aria-hidden="true" className="size-4 text-not-quite" strokeWidth={3} />}
          {state === "open" && <DotIcon aria-hidden="true" className="size-4 text-pencil-soft" strokeWidth={3} />}
          <span>{text}</span>
          <span className={cn("text-caption font-bold", state === "missed" ? "line-through" : "text-ink")}>{`+${xp} XP`}</span>
          {state !== "open" && <span className="sr-only">{SPOKEN[state]}</span>}
        </li>
      ))}
    </ul>
  );
}
