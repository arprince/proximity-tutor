// What sits under a problem, which changes with the problem's phase.

import type { AnswerMove } from "@/api/client";
import { useProblemMove } from "@/api/mutations";
import { AnswerForm } from "@/components/problem/answer-form";
import type { Answer } from "@/components/problem/answer-form";
import { ProblemDone } from "@/components/problem/done-panel";
import { ShowSolutionButton } from "@/components/problem/show-solution-button";
import { Button } from "@/components/ui/button";
import { useSecondsUntil } from "@/hooks/use-seconds-until";
import { assertNever } from "@/lib/types";
import type { ProblemView } from "@/lib/types";

const WRITE_A_STEP = "Write a step first.";
const WRITE_SOMETHING = "Write something first.";

const answerMove = (kind: AnswerMove["kind"], answer: Answer): AnswerMove => ({ kind, ...answer });

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** "Get hint 1 of 3", or, while a faded hint waits, the time left: "Hint 1 of 3 in 0:42". */
function HintButton({ view, busy, onClick }: { view: ProblemView; busy: boolean; onClick: () => void }) {
  const seconds = useSecondsUntil(view.hint.status === "waiting" ? view.hint.opensAt : null);
  const which = `${view.hintLevel + 1} of ${view.maxHints}`;
  return (
    <Button type="button" variant="outline" disabled={busy || view.hint.status === "none" || seconds > 0} onClick={onClick}>
      {seconds > 0 ? `Hint ${which} in ${clock(seconds)}` : `Get hint ${which}`}
    </Button>
  );
}

/** The countdown on the button gives the time; this says why. */
const FADED_NOTE = "You're past halfway on this skill, so hints wait a minute.";

function hintFootnote(view: ProblemView): string {
  if (view.hintLevel >= view.maxHints) return "You've used every hint. Show Solution walks you through it, then you explain it back.";
  const faded = view.hint.status === "waiting" || (view.hint.status === "open" && view.hint.faded);
  return faded ? FADED_NOTE : "Hints are free and don't affect your XP.";
}

function AttemptForm({ view }: { view: ProblemView }) {
  const { send, pending } = useProblemMove(view);
  const busy = pending !== null;
  const outOfHints = view.hintLevel >= view.maxHints;
  return (
    <AnswerForm
      label="Your work"
      placeholder="Write your next step or your whole attempt."
      submitLabel="Check my work"
      emptyMessage={WRITE_A_STEP}
      askConfidence
      busy={busy}
      onSend={(answer, sent) => {
        send(answerMove("attempt", answer), { onSuccess: sent });
      }}
      actions={
        <>
          {!outOfHints && (
            // A new wait starts a new countdown.
            <HintButton
              key={view.hint.status === "waiting" ? view.hint.opensAt : view.hint.status}
              view={view}
              busy={busy}
              onClick={() => {
                send({ kind: "hint" });
              }}
            />
          )}
          {view.revealAvailable && <ShowSolutionButton view={view} />}
        </>
      }
      footnote={hintFootnote(view)}
    />
  );
}

function ReviewForm({ view }: { view: ProblemView }) {
  const { send, pending } = useProblemMove(view);
  return (
    <AnswerForm
      label="Your work"
      note="One try, no hints. Pulling it from memory after a break is what makes it stick."
      placeholder="Work it from memory. You've solved one like this earlier."
      submitLabel="Check my work"
      emptyMessage={WRITE_A_STEP}
      askConfidence
      busy={pending !== null}
      onSend={(answer, sent) => {
        send(answerMove("attempt", answer), { onSuccess: sent });
      }}
    />
  );
}

function TransferForm({ view }: { view: ProblemView }) {
  const { send, pending } = useProblemMove(view);
  const busy = pending !== null;
  return (
    <AnswerForm
      label="Transfer Check: your work on the new problem"
      note="No hints on this one, so it earns the most XP: 50 for a pass. It shows what you can do on your own and moves your skill the most. Miss it and you'll get a fresh one."
      placeholder="Work the new problem on your own."
      submitLabel="Check my work"
      emptyMessage={WRITE_A_STEP}
      askConfidence
      busy={busy}
      onSend={(answer, sent) => {
        send(answerMove("transfer", answer), { onSuccess: sent });
      }}
      actions={
        view.skipTransferAvailable && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              send({ kind: "skip-transfer" });
            }}
          >
            Finish for now
          </Button>
        )
      }
      footnote={`New problem ${view.transferTries + 1} of ${view.maxTransferTries}.`}
    />
  );
}

function ExplainForm({ view }: { view: ProblemView }) {
  const { send, pending } = useProblemMove(view);
  const busy = pending !== null;
  return (
    <AnswerForm
      label={view.kind === "check" ? "Explain why the method works on this new problem, in your own words" : "Explain why this method works in your own words"}
      note={view.explainRetry ? "That didn't explain the method yet. One more try: say why the steps you used work." : null}
      placeholder="For example: after dividing by h, the leftover h terms vanish as h goes to 0, because…"
      submitLabel="Send explanation"
      emptyMessage={WRITE_SOMETHING}
      busy={busy}
      onSend={({ text }, sent) => {
        send({ kind: "explain", text }, { onSuccess: sent });
      }}
      actions={
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => {
            send({ kind: "skip-explanation" });
          }}
        >
          Skip explanation
        </Button>
      }
      caption="Optional. You earn XP for a real try, then more for a key idea, the steps, why the method works, and where else it applies."
    />
  );
}

function DiscussForm({ view }: { view: ProblemView }) {
  const { send, pending } = useProblemMove(view);
  const busy = pending !== null;
  return (
    <AnswerForm
      label="Your thinking"
      placeholder="Write what you think and why. The tutor will ask about it."
      submitLabel="Send"
      emptyMessage={WRITE_SOMETHING}
      busy={busy}
      onSend={({ text }, sent) => {
        send({ kind: "discuss", text }, { onSuccess: sent });
      }}
      actions={
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => {
            send({ kind: "finish-discussion" });
          }}
        >
          Mark as done
        </Button>
      }
    />
  );
}

export function Composer({ view }: { view: ProblemView }) {
  switch (view.phase) {
    case "attempt":
      return view.kind === "review" ? <ReviewForm view={view} /> : <AttemptForm view={view} />;
    case "transfer":
      return <TransferForm view={view} />;
    case "explain":
      return <ExplainForm view={view} />;
    case "discuss":
      return <DiscussForm view={view} />;
    case "done":
      return <ProblemDone view={view} />;
    default:
      return assertNever(view.phase);
  }
}
