import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

const DOT_DELAYS = ["[animation-delay:0s]", "[animation-delay:0.15s]", "[animation-delay:0.3s]"];

/** A pending tutor note where the reply will land: three dots and what the tutor is doing. */
export function Thinking({ label, className = "" }: { label: string; className?: string }) {
  const note = useRef<HTMLDivElement>(null);

  useEffect(() => {
    note.current?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, []);

  return (
    <div ref={note} role="status" className={cn("flex max-w-[72ch] items-center gap-3 rounded-r-md border-l-[3px] border-ink bg-ink-wash px-4 py-3 text-label font-semibold text-ink", className)}>
      <span aria-hidden="true" className="inline-flex gap-[5px]">
        {DOT_DELAYS.map((delay) => (
          <i key={delay} className={cn("size-2 animate-dot-bounce rounded-full bg-ink motion-reduce:animate-none motion-reduce:opacity-80", delay)} />
        ))}
      </span>
      <span>{label}</span>
    </div>
  );
}
