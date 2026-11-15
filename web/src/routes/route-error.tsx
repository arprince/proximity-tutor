import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useNavigate, useRouteError } from "react-router";
import { PageGrid } from "@/components/page-grid";
import { Button } from "@/components/ui/button";
import { paths } from "@/lib/paths";

/** A screen that couldn't load, with the server's reason. */
export function RouteError() {
  const error = useRouteError();
  const client = useQueryClient();
  const navigate = useNavigate();

  // A failed query stays failed in the cache, so clearing it lets the next visit try again.
  useEffect(() => {
    client.removeQueries({ predicate: (query) => query.state.status === "error" });
  }, [client]);

  return (
    <section className="grid max-w-[52ch] gap-3 pt-8">
      <h1 className="text-3xl font-semibold">That didn't load</h1>
      <p>{error instanceof Error ? error.message : "Something went wrong."}</p>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          onClick={() => {
            void navigate(0);
          }}
        >
          Try again
        </Button>
        <Button variant="outline" asChild>
          <Link to={paths.home}>Back to start</Link>
        </Button>
      </div>
    </section>
  );
}

/** The same, for when there's no homework layout around it. */
export function PageError() {
  return (
    <PageGrid>
      <main className="[grid-area:main]">
        <RouteError />
      </main>
    </PageGrid>
  );
}
