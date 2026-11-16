import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { toast } from "sonner";
import { PillRadio } from "@/components/pill-radio";
import type { PillOption } from "@/components/pill-radio";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Rating } from "@/lib/types";

const CONFIDENCE: readonly PillOption<Rating>[] = [
  { value: 1, label: "Just guessing" },
  { value: 2, label: "Fairly sure" },
  { value: 3, label: "Certain" },
];

export interface Answer {
  text: string;
  /** Optional: an unrated attempt isn't counted toward calibration. */
  confidence: Rating | null;
}

interface AnswerFormProps {
  label: string;
  placeholder: string;
  submitLabel: string;
  /** Shown when there's nothing to send. */
  emptyMessage: string;
  busy: boolean;
  /** `sent` clears the box. It's left to the caller, so a failed send keeps the draft. */
  onSend: (answer: Answer, sent: () => void) => void;
  /** Sits between the label and the box. */
  note?: ReactNode;
  askConfidence?: boolean;
  /** Sits between the box and the buttons. */
  caption?: ReactNode;
  /** Other buttons, beside the send button. Give each `type="button"`. */
  actions?: ReactNode;
  footnote?: ReactNode;
}

/** An answer box that owns its draft. Ctrl+Enter sends, and focus returns here when the tutor is done. */
export function AnswerForm({ label, placeholder, submitLabel, emptyMessage, busy, onSend, note, caption, askConfidence = false, actions, footnote }: AnswerFormProps) {
  const [draft, setDraft] = useState("");
  const [confidence, setConfidence] = useState<Rating | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!busy) box.current?.focus();
  }, [busy]);

  const send = (): void => {
    if (!draft.trim()) {
      toast(emptyMessage);
      return;
    }
    onSend({ text: draft, confidence }, () => {
      setDraft("");
      setConfidence(null);
    });
  };

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    send();
  };

  const sendOnCtrlEnter = (e: KeyboardEvent): void => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      send();
    }
  };

  return (
    <form onSubmit={submit} className="grid max-w-[72ch] gap-3">
      <Label htmlFor="work" className="text-base leading-normal font-bold">
        {label}
      </Label>
      {note && <p className="text-sm text-pencil-soft">{note}</p>}
      <Textarea
        ref={box}
        id="work"
        rows={4}
        value={draft}
        placeholder={placeholder}
        disabled={busy}
        onChange={(e) => {
          setDraft(e.target.value);
        }}
        onKeyDown={sendOnCtrlEnter}
        className="min-h-28 resize-y px-3 py-2.5"
      />
      {askConfidence && <PillRadio legend="How sure are you?" legendClassName="mr-1.5 text-label text-pencil-soft" options={CONFIDENCE} value={confidence} onChange={setConfidence} disabled={busy} />}
      {caption && <p className="text-sm text-pencil-soft">{caption}</p>}
      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
        {actions}
      </div>
      {footnote && (
        <p aria-live="polite" className="text-sm text-pencil-soft">
          {footnote}
        </p>
      )}
    </form>
  );
}
