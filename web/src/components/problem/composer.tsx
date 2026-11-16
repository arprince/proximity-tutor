// What sits under a problem, which changes with the problem's phase.

import type { AnswerMove } from "@/api/client";
import { useProblemMove } from "@/api/mutations";
import { AnswerForm } from "@/components/problem/answer-form";
import type { Answer } from "@/components/problem/answer-form";
import { ProblemDone } from "@/components/problem/done-panel";
import { ShowSolutionButton } from "@/components/problem/show-solution-button";
import { Button } from "@/components/ui/button";
import { assertNever } from "@/lib/types";
import type { ProblemView } from "@/lib/types";

const WRITE_A_STEP = "Write a step first.";
const WRITE_SOMETHING = "Write something first.";

const answerMove = (kind: AnswerMove["kind"], answer: Answer): AnswerMove => ({ kind, ...answer });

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
            <Button
              type="button"
              variant="outline"
              disabled={busy || !view.hintAvailable}
              onClick={() => {
                send({ kind: "hint" });
              }}
            >
              {`Get hint ${view.hintLevel + 1} of ${view.maxHints}`}
            </Button>
          )}
          {view.revealAvailable && <ShowSolutionButton view={view} />}
        </>
      }
      footnote={outOfHints ? "You've used every hint. Show Solution walks you through it, then you explain it back." : "Hints are free and don't affect your XP."}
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
