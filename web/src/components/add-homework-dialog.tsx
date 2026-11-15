import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";
import { useAddHomework, useIsTutorBusy } from "@/api/mutations";
import { appQuery } from "@/api/queries";
import { Thinking } from "@/components/problem/thinking";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface AddHomeworkDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Stays open while the tutor reads the homework, so nothing typed or chosen is lost if that fails. */
export function AddHomeworkDialog({ open, onOpenChange }: AddHomeworkDialogProps) {
  const { data: app } = useQuery(appQuery);
  const readsFiles = app?.readsFiles ?? false;
  const add = useAddHomework();
  const tutorIsBusy = useIsTutorBusy();
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const close = (): void => {
    setFile(null);
    toast.dismiss();
    onOpenChange(false);
  };

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!text.trim() && !file) {
      toast("Paste the problems or choose a file.");
    } else if (tutorIsBusy()) {
      toast("Wait for the tutor to finish its reply, then add your homework.");
    } else {
      add.mutate(
        { text, file },
        {
          onSuccess: () => {
            setText("");
            close();
          },
        },
      );
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) onOpenChange(true);
        else if (!add.isPending) close();
      }}
    >
      <DialogContent showCloseButton={false} className="gap-3 rounded-lg bg-surface sm:max-w-[560px]">
        <form onSubmit={submit} className="grid gap-3">
          <DialogHeader>
            <DialogTitle className="text-left text-xl font-bold">Add homework</DialogTitle>
            <DialogDescription className="sr-only">Paste the problems or upload a file.</DialogDescription>
          </DialogHeader>
          <Label htmlFor="homework-text" className="text-base">
            Paste the problems
          </Label>
          <Textarea
            id="homework-text"
            rows={8}
            value={text}
            disabled={add.isPending}
            onChange={(e) => {
              // Changing the homework answers whatever the last message said about it.
              toast.dismiss();
              setText(e.target.value);
            }}
            placeholder="1. Use the limit definition to find f'(x) for f(x) = 3x^2 + 2x."
            className="min-h-44 resize-y"
          />
          <Label htmlFor="homework-file" className="text-base">
            Or upload a PDF or photo
          </Label>
          <Input
            id="homework-file"
            type="file"
            accept=".pdf,image/png,image/jpeg,image/webp"
            disabled={!readsFiles || add.isPending}
            onChange={(e) => {
              toast.dismiss();
              setFile(e.target.files?.[0] ?? null);
            }}
          />
          {!readsFiles && <p className="text-sm text-pencil-soft">The AI tool you picked can't read files. Paste the problem text instead.</p>}
          {add.isPending ? (
            <Thinking label="Reading Your Homework" />
          ) : (
            <DialogFooter className="flex-row justify-start gap-2.5 sm:justify-start">
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit">Add homework</Button>
            </DialogFooter>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
