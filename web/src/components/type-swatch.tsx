import type { TypeSlot } from "@/lib/type-colors";
import { cn } from "@/lib/utils";

/** A small square in a question type's color. It sits beside the type's name, which carries the meaning. */
export function TypeSwatch({ slot, className = "" }: { slot: TypeSlot; className?: string }) {
  return <span aria-hidden="true" data-type={slot} className={cn("inline-block size-2.5 shrink-0 rounded-[3px] bg-(--type)", className)} />;
}
