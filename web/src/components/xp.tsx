// Every XP award wears the same amber pill.

import { useState } from "react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const XP_PILL = "rounded-full bg-highlight font-bold text-on-highlight";

/** Earned XP rising out of whatever earned it, gone when its animation ends. */
function XpPop({ amount }: { amount: number }) {
  const [finished, setFinished] = useState(false);
  if (finished) return null;
  return (
    <span
      aria-hidden="true"
      onAnimationEnd={() => {
        setFinished(true);
      }}
      className={cn(
        XP_PILL,
        "pointer-events-none absolute bottom-[calc(100%+12px)] left-1/2 z-10 -translate-x-1/2 px-[18px] py-1.5 text-2xl whitespace-nowrap shadow-[0_6px_20px_rgb(227_169_25/0.45)]",
        "animate-xp-rise motion-reduce:animate-xp-fade",
      )}
    >
      {`+${amount} XP`}
    </span>
  );
}

/** XP noted on the work that earned it. `pop` is for XP just earned. */
export function XpChip({ amount, pop = false }: { amount: number; pop?: boolean }) {
  return (
    <span className="relative inline-flex">
      <span className={cn(XP_PILL, "inline-block px-2 text-caption")}>{`+${amount} XP`}</span>
      {pop && <XpPop amount={amount} />}
    </span>
  );
}

/** Pops XP up from a control that earned it, and says so to screen readers. */
export function XpSource({ earned, children }: { earned: number; children: ReactNode }) {
  return (
    <span className="relative inline-flex">
      {children}
      {earned > 0 && <XpPop amount={earned} />}
      <span aria-live="polite" className="sr-only">
        {earned > 0 ? `Plus ${earned} XP.` : ""}
      </span>
    </span>
  );
}
