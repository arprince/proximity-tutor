// The big moments, drawn over the page: the gold star and confetti for a reached goal. The wrap-up
// throws its own confetti. Nothing else does, so confetti keeps meaning something.

import { createContext, use, useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { XP_PILL } from "@/components/xp";
import { useCountUp } from "@/hooks/use-count-up";
import type { GoalView } from "@/lib/types";
import { cn } from "@/lib/utils";

const SHOWN_MS = 3800;
const LEAVING_MS = 350;
const CONFETTI_MS = 2400;
const CONFETTI_PIECES = 90;
const PIECE_COLORS = ["bg-highlight", "bg-ink", "bg-solved"];

/** Marks a reached goal. */
type Celebrate = (goal: GoalView) => void;

const CelebrateContext = createContext<Celebrate | null>(null);

export function useCelebrate(): Celebrate {
  const celebrate = use(CelebrateContext);
  if (!celebrate) throw new Error("This component needs a CelebrationProvider above it.");
  return celebrate;
}

interface Celebration {
  id: number;
  /** Null once the gold star has closed, while the confetti may still be falling. */
  goal: GoalView | null;
}

/**
 * Reaching a goal the learner chose is the biggest moment in a session: a gold star with the
 * goal and its XP counting up. It closes itself, or on a click.
 */
function GoalCard({ goal, onClosed }: { goal: GoalView; onClosed: (goal: GoalView) => void }) {
  const [leaving, setLeaving] = useState(false);
  const shown = useCountUp(goal.xp, { from: 0, durationMs: 900, delay: LEAVING_MS });

  useEffect(() => {
    const timer = leaving
      ? setTimeout(() => {
          onClosed(goal);
        }, LEAVING_MS)
      : setTimeout(() => {
          setLeaving(true);
        }, SHOWN_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [leaving, goal, onClosed]);

  return (
    // Hidden from screen readers, which hear the news from the provider's announcement instead.
    <div
      aria-hidden="true"
      onClick={() => {
        setLeaving(true);
      }}
      className={cn(
        "fixed top-1/2 left-1/2 z-20 grid w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 cursor-pointer justify-items-center gap-1.5 rounded-xl border-2 border-highlight bg-surface px-6 pt-7 pb-6 text-center text-pencil",
        "shadow-[0_0_0_8px_rgb(227_169_25/0.18),0_24px_60px_rgb(20_28_25/0.3)]",
        leaving ? "animate-goal-out" : "animate-goal-in",
        "motion-reduce:animate-none",
      )}
    >
      <svg viewBox="0 0 100 100" width="96" height="96" className="block animate-star-spin overflow-visible motion-reduce:animate-none">
        <path d="M50 6l12.9 28.2 30.8 3.4-23 20.8 6.4 30.3L50 73.3 22.9 88.7l6.4-30.3-23-20.8 30.8-3.4z" className="fill-highlight stroke-[#8a6206] stroke-3 [stroke-linejoin:round]" />
        <path d="M34 51l11 11 21-23" className="animate-tick fill-none stroke-on-highlight stroke-7 [stroke-dasharray:60] [stroke-dashoffset:60] [stroke-linecap:round] motion-reduce:animate-none motion-reduce:[stroke-dashoffset:0]" />
      </svg>
      <p className="mt-1.5 text-3xl font-semibold">Goal reached</p>
      <p className="max-w-[32ch] text-pencil-soft">{goal.text}</p>
      <p className={cn(XP_PILL, "mt-2 px-[22px] py-1.5 text-4xl tabular-nums")}>{`+${shown} XP`}</p>
    </div>
  );
}

export function ConfettiBurst() {
  const [pieces] = useState(() => Array.from({ length: CONFETTI_PIECES }, () => ({ left: Math.random() * 100, delay: Math.random() * 0.4 })));
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFinished(true);
    }, CONFETTI_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);

  if (finished) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden motion-reduce:hidden">
      {pieces.map((piece, i) => (
        <i key={i} className={cn("absolute -top-3 h-3 w-2 animate-fall", PIECE_COLORS[i % PIECE_COLORS.length])} style={{ left: `${piece.left}%`, animationDelay: `${piece.delay}s` }} />
      ))}
    </div>
  );
}

export function CelebrationProvider({ children }: { children: ReactNode }) {
  const [celebration, setCelebration] = useState<Celebration | null>(null);

  const celebrate = useCallback<Celebrate>((goal) => {
    setCelebration((last) => ({ id: (last?.id ?? 0) + 1, goal }));
  }, []);

  /** The gold star has closed: its news stays a while as a message. */
  const closeGoal = useCallback((goal: GoalView) => {
    setCelebration((current) => current && { ...current, goal: null });
    toast(`Goal reached: ${goal.text}. +${goal.xp} XP`, { duration: 7000 });
  }, []);

  const goal = celebration?.goal;
  return (
    <CelebrateContext value={celebrate}>
      {children}
      {celebration && <ConfettiBurst key={celebration.id} />}
      {goal && <GoalCard goal={goal} onClosed={closeGoal} />}
      <p aria-live="polite" className="sr-only">
        {goal ? `Goal reached: ${goal.text}. Plus ${goal.xp} XP.` : ""}
      </p>
    </CelebrateContext>
  );
}
