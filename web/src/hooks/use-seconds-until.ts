import { useEffect, useState } from "react";

/**
 * Whole seconds left until `at`, ticking once a second, and 0 once it has passed or when `at` is
 * null. It reads the clock when it mounts, so give its component a new key when `at` changes.
 */
export function useSecondsUntil(at: string | null): number {
  const target = at === null ? 0 : Date.parse(at);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (target <= Date.now()) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= target) clearInterval(id);
    }, 1000);
    return () => {
      clearInterval(id);
    };
  }, [target]);
  return Math.max(0, Math.ceil((target - now) / 1000));
}
