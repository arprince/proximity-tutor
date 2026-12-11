import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Skills, then the questions, then the work. The skills column appears once homework has skills. */
const COLUMNS = {
  withSkills: "md:grid-cols-[240px_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:[grid-template-areas:'skills_main''nav_main'] lg:grid-cols-[200px_260px_minmax(0,1fr)] lg:grid-rows-none lg:[grid-template-areas:'skills_nav_main']",
  withoutSkills: "md:grid-cols-[260px_minmax(0,1fr)] md:[grid-template-areas:'nav_main']",
};

/** Homework pages widen on a wide screen, to fit the lesson notes beside the work. */
export const NOTES_WIDTH = "wide:max-w-[1700px]";

export function PageGrid({ withSkills = false, withNotes = false, children }: { withSkills?: boolean; withNotes?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        "mx-auto grid max-w-[1380px] grid-cols-1 items-start gap-6 px-4 pt-5 pb-12 [grid-template-areas:'skills''nav''main'] md:gap-8 md:px-6 md:pt-7 md:pb-16",
        withSkills ? COLUMNS.withSkills : COLUMNS.withoutSkills,
        withNotes && NOTES_WIDTH,
      )}
    >
      {children}
    </div>
  );
}
