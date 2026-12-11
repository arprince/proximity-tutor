import { Suspense, useState } from "react";
import { Outlet } from "react-router";
import { HomeworkMeters } from "@/components/homework-meters";
import { HomeworkNav } from "@/components/homework-nav";
import { LessonNotes } from "@/components/lesson-notes";
import { PageGrid } from "@/components/page-grid";
import { SkillsRail } from "@/components/skills-rail";
import { WhyLink } from "@/components/why-link";
import { XpLink } from "@/components/xp-link";
import { useHomework } from "@/hooks/use-route-data";

export function HomeworkLayout() {
  const homework = useHomework();
  // Closed until the learner opens them, then open from problem to problem until they close them.
  const [notesOpen, setNotesOpen] = useState(false);
  return (
    // Room at the end of the page for the bars fixed below it, so they never cover the last line.
    <div className="pb-[4.5rem]">
      <PageGrid withSkills={homework.skills.length > 0} withNotes>
      <SkillsRail skills={homework.skills} />
      <nav aria-label="Homework" className="flex flex-col gap-6 [grid-area:nav]">
        <HomeworkNav homework={homework} />
        <div className="flex flex-col items-start">
          <WhyLink />
          <XpLink />
        </div>
      </nav>
      {/* On a wide screen the notes are a column to the right of the work; otherwise they sit above it. */}
      <main className="[grid-area:main] wide:grid wide:grid-cols-[minmax(0,1fr)_auto] wide:items-start wide:gap-8">
        <LessonNotes skills={homework.skills} open={notesOpen} onOpenChange={setNotesOpen} className="mb-5 wide:order-last wide:mb-0" />
        <div className="min-w-0">
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      </PageGrid>
      <HomeworkMeters homework={homework} />
    </div>
  );
}
