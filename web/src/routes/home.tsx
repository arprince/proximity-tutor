import { useState } from "react";
import { Navigate } from "react-router";
import { AddHomeworkDialog } from "@/components/add-homework-dialog";
import { PageGrid } from "@/components/page-grid";
import { Button } from "@/components/ui/button";
import { useAppState } from "@/hooks/use-route-data";
import { paths } from "@/lib/paths";

/** The most recent homework, or an invitation to add some. */
export function Home() {
  const { assignments } = useAppState();
  const [adding, setAdding] = useState(false);

  const latest = assignments[0];
  if (latest) return <Navigate to={paths.homework(latest.id)} replace />;

  return (
    <PageGrid>
      <main className="[grid-area:main]">
        <section className="grid max-w-[52ch] gap-3 pt-8">
          <h1 className="text-3xl font-semibold">Add your homework to start</h1>
          <p>Paste the problems or upload a PDF or photo. Proximity Tutor works through them with you one step at a time: you try first, and hints are there when you're stuck.</p>
          <div>
            <Button
              onClick={() => {
                setAdding(true);
              }}
            >
              Add homework
            </Button>
          </div>
        </section>
      </main>
      <AddHomeworkDialog open={adding} onOpenChange={setAdding} />
    </PageGrid>
  );
}
