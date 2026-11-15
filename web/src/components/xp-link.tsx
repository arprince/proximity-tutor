// "How XP works": every way to earn XP and what each pays, from the server's own table.

import { useQuery } from "@tanstack/react-query";
import { appQuery } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { XP_PILL } from "@/components/xp";
import { cn } from "@/lib/utils";

export function XpLink() {
  const { data: app } = useQuery(appQuery);
  if (!app) return null;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="link">How XP works</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] gap-3 overflow-y-auto rounded-lg bg-surface sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="text-left text-xl font-bold">How XP works</DialogTitle>
          <DialogDescription className="text-left text-base text-pencil">XP rewards correct work and the habits that make it stick. Here's everything that earns it.</DialogDescription>
        </DialogHeader>
        {app.xpRules.map((section) => (
          <section key={section.title} className="grid gap-1.5">
            <h3 className="text-label font-bold text-pencil-soft">{section.title}</h3>
            <ul className="grid gap-1">
              {section.rules.map((rule) => (
                <li key={rule.action} className="flex items-baseline justify-between gap-4 border-b py-1">
                  <span>{rule.action}</span>
                  <span className={cn(XP_PILL, "shrink-0 px-2 text-caption")}>{`+${rule.xp} XP`}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p>A wrong answer never costs XP, and hints are free. The XP bar at the bottom shows how much of this homework's XP you've earned. XP is for practice and feedback, not a grade.</p>
        <DialogFooter className="justify-start sm:justify-start">
          <DialogClose asChild>
            <Button>Got it</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
