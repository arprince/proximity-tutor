import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/motion";

interface CountUp {
  /** Where to start on first render. Defaults to the target, so nothing moves until the target changes. */
  from?: number;
  /** Defaults to longer for a bigger gain, within limits. */
  durationMs?: number;
  delay?: number;
}

const byDistance = (distance: number): number => Math.min(1600, 500 + distance * 15);

/** A number that eases up to `target` whenever the target grows. A drop, or reduced motion, jumps straight there. */
export function useCountUp(target: number, { from = target, durationMs, delay = 0 }: CountUp = {}): number {
  const [shown, setShown] = useState(from);
  const latest = useRef(from);

  useEffect(() => {
    const start = latest.current;
    const paint = (value: number): void => {
      latest.current = value;
      setShown(value);
    };
    if (start >= target || prefersReducedMotion()) {
      paint(target);
      return undefined;
    }
    const startedAt = performance.now() + delay;
    const length = durationMs ?? byDistance(target - start);
    let frame = requestAnimationFrame(function step(now: number) {
      const t = Math.min(1, Math.max(0, (now - startedAt) / length));
      paint(Math.round(start + (target - start) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [target, durationMs, delay]);

  return shown;
}
