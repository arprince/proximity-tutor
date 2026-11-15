// The settings menu: picking an AI tool, adding homework, and restarting the session.

import { useQuery } from "@tanstack/react-query";
import { MenuIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useChangeRunner, useIsTutorBusy, useRestartSession } from "@/api/mutations";
import { appQuery } from "@/api/queries";
import { AddHomeworkDialog } from "@/components/add-homework-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import type { AppState } from "@/lib/types";

function RunnerPicker({ app }: { app: AppState }) {
  const changeRunner = useChangeRunner();
  const pick = (id: string): void => {
    const runner = app.runners.find((r) => r.id === id);
    if (runner) changeRunner.mutate(runner);
  };
  return (
    <>
      <Label htmlFor="runner" className="text-label font-bold">
        AI tool
      </Label>
      <Select value={app.runner} onValueChange={pick}>
        <SelectTrigger id="runner" className="w-full bg-surface text-base">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {app.runners.map((r) => (
            <SelectItem key={r.id} value={r.id} disabled={!r.ok} className="text-base">
              {r.ok ? r.label : `${r.label} (not installed)`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}

/** Asks once before clearing everything. The menu unmounts this on close, so a half-made restart is forgotten. */
function RestartControl({ onRestarted }: { onRestarted: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const restart = useRestartSession();
  const tutorIsBusy = useIsTutorBusy();

  const confirm = (): void => {
    if (tutorIsBusy()) toast("Wait for the tutor to finish its reply, then restart.");
    else restart.mutate(undefined, { onSuccess: onRestarted });
  };

  if (!confirming) {
    return (
      <Button
        variant="destructive-outline"
        className="mt-1"
        onClick={() => {
          setConfirming(true);
        }}
      >
        Restart session
      </Button>
    );
  }
  return (
    <div className="grid gap-2 pt-1">
      <p className="text-sm text-pencil-soft">This clears all homework, XP, skills, and reviews. Your AI tool choice stays.</p>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button variant="destructive" disabled={restart.isPending} onClick={confirm}>
          Restart session
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setConfirming(false);
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const { data: app } = useQuery(appQuery);

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon-lg" aria-label="Settings" className="[&_svg:not([class*='size-'])]:size-6">
            <MenuIcon aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" sideOffset={6} aria-label="Settings" className="grid w-[min(300px,calc(100vw-32px))] gap-2.5 rounded-lg bg-surface p-[18px]">
          <h2 className="text-lg font-semibold">Settings</h2>
          {app && <RunnerPicker app={app} />}
          <Button
            variant="outline"
            onClick={() => {
              setOpen(false);
              setAdding(true);
            }}
          >
            Add homework
          </Button>
          <Separator className="mt-1" />
          <RestartControl
            onRestarted={() => {
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      <AddHomeworkDialog open={adding} onOpenChange={setAdding} />
    </>
  );
}
