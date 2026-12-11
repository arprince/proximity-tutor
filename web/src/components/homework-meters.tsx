// How far along the homework is, and how well it's going: XP earned out of the most it can pay.
// Both come with the homework from the server, so they always match the list. They stay in view at
// the bottom of the screen: a clear goal and immediate feedback on progress toward it keep the
// learner in the flow channel (M1-10).

import { useState } from "react";
import type { ReactNode } from "react";
import { NOTES_WIDTH } from "@/components/page-grid";
import { Progress } from "@/components/ui/progress";
import { useCountUp } from "@/hooks/use-count-up";
import type { AssignmentView } from "@/lib/types";
import { cn } from "@/lib/utils";

const share = (part: number, whole: number): number => (whole > 0 ? Math.min(100, (100 * part) / whole) : 0);

interface MeterProps {
  label: string;
  /** What the bar says in words, for screen readers. */
  valueText: string;
  value: number;
  indicatorClassName: string;
  /** The reading shown above the bar. */
  children: ReactNode;
}

/** One row: the label, a bar across the width, and the reading. */
function Meter({ label, valueText, value, indicatorClassName, children }: MeterProps) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 text-label">
      <span className="text-pencil-soft">{label}</span>
      <Progress value={value} aria-label={label} getValueLabel={() => valueText} className="h-2.5" indicatorClassName={indicatorClassName} />
      {children}
    </div>
  );
}

const READING = "min-w-[11ch] text-right font-bold tabular-nums";

function ItemsMeter({ done, total }: AssignmentView["progress"]) {
  const finished = total > 0 && done === total;
  const reading = finished ? "All done" : `${done} of ${total} done`;
  return (
    <Meter label="Progress" valueText={reading} value={share(done, total)} indicatorClassName={cn(finished && "bg-solved")}>
      <span className={cn(READING, finished && "text-solved")}>{reading}</span>
    </Meter>
  );
}

/** XP counts up as it's earned, and the number pulses each time it grows, while the bar eases along. */
function XpMeter({ earned, possible }: AssignmentView["xp"]) {
  const shown = useCountUp(earned);
  const [loaded] = useState(earned);
  return (
    <Meter label="XP" valueText={`${earned} of ${possible} XP`} value={share(earned, possible)} indicatorClassName="bg-highlight">
      {/* A new key restarts the pulse when XP arrives twice in a row. */}
      <span key={earned} className={cn(READING, "inline-block", earned !== loaded && "animate-xp-bump motion-reduce:animate-none")}>
        {`${shown} of ${possible} XP`}
      </span>
    </Meter>
  );
}

/** Fixed to the very bottom of the screen, whatever the page's length; as wide as the page content above it. */
export function HomeworkMeters({ homework }: { homework: AssignmentView }) {
  return (
    <footer aria-label="Homework progress" className="fixed inset-x-0 bottom-0 z-10 border-t bg-surface">
      <div className={cn("mx-auto grid max-w-[1380px] gap-1.5 px-4 py-2.5 md:px-6", NOTES_WIDTH)}>
        <ItemsMeter {...homework.progress} />
        <XpMeter {...homework.xp} />
      </div>
    </footer>
  );
}
