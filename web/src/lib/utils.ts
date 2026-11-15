import { clsx } from "clsx";
import type { ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** Our extra font sizes, which it would otherwise take for colors and merge away. */
const twMerge = extendTailwindMerge({ extend: { theme: { text: ["caption", "label"] } } });

/** Joins class names, letting later Tailwind utilities win over earlier ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
