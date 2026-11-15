import { Suspense } from "react";
import { Outlet } from "react-router";
import { HomeworkMeters } from "@/components/homework-meters";
import { HomeworkNav } from "@/components/homework-nav";
import { PageGrid } from "@/components/page-grid";
import { SkillsRail } from "@/components/skills-rail";
import { WhyLink } from "@/components/why-link";
import { XpLink } from "@/components/xp-link";
import { useHomework } from "@/hooks/use-route-data";

export function HomeworkLayout() {
  const homework = useHomework();
  return (
    // Room at the end of the page for the bars fixed below it, so they never cover the last line.
    <div className="pb-[4.5rem]">
      <PageGrid withSkills={homework.skills.length > 0}>
      <SkillsRail skills={homework.skills} />
      <nav aria-label="Homework" className="flex flex-col gap-6 [grid-area:nav]">
        <HomeworkNav homework={homework} />
        <div className="flex flex-col items-start">
          <WhyLink />
          <XpLink />
        </div>
      </nav>
      <main className="[grid-area:main]">
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </main>
      </PageGrid>
      <HomeworkMeters homework={homework} />
    </div>
  );
}
