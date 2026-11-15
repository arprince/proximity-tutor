import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { appQuery } from "@/api/queries";
import { SettingsMenu } from "@/components/settings-menu";
import { useCountUp } from "@/hooks/use-count-up";
import { cn } from "@/lib/utils";

/** Just the running total: there are no levels (TA decision). It counts up, so every gain is felt here too. */
function XpTotal({ xp }: { xp: number }) {
  const shown = useCountUp(xp);
  const [loadedXp] = useState(xp);
  return (
    <p className="ml-auto shrink-0 text-label whitespace-nowrap">
      {/* A new key restarts the pulse when XP arrives twice in a row. */}
      <strong key={xp} className={cn("inline-block", xp !== loadedXp && "animate-xp-bump motion-reduce:animate-none")}>
        {`${shown} XP`}
      </strong>
    </p>
  );
}

export function AppHeader() {
  const { data: app } = useQuery(appQuery);
  return (
    <header className="flex items-center gap-3 border-b bg-surface px-4 py-2.5 md:gap-6 md:px-6">
      <p className="grid leading-tight">
        <span className="text-xl font-semibold">Proximity Tutor</span>
        <span className="text-label text-pencil-soft italic">Teach. Don't Tell.</span>
      </p>
      {app ? <XpTotal xp={app.progress.xp} /> : <span className="ml-auto" />}
      <SettingsMenu />
    </header>
  );
}
