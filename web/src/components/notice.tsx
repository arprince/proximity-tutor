import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

/** A short note the learner should read: a dashed margin box. */
export function Notice({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <Alert role="note" className={cn("block max-w-[72ch] rounded-md border-dashed border-pencil-soft bg-surface px-3 py-2 text-sm text-pencil", className)}>
      {children}
    </Alert>
  );
}
