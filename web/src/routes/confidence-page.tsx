// A Confidence Check: rate each question type, then, at the end, see how the ratings compare with
// the work. Calibration needs that comparison; a feeling of confidence alone often misleads (M1-08).

import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Link, Navigate } from "react-router";
import { toast } from "sonner";
import { useRateConfidence } from "@/api/mutations";
import { PillRadio } from "@/components/pill-radio";
import type { PillOption } from "@/components/pill-radio";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { XpSource } from "@/components/xp";
import { useHomework, useRouteParam } from "@/hooks/use-route-data";
import { nextStep } from "@/lib/homework";
import { paths, stepPath } from "@/lib/paths";
import { assertNever } from "@/lib/types";
import type { AssignmentView, ConfidenceResult, ConfidenceStage, ConfidenceView, Rating, Ratings } from "@/lib/types";
import { cn } from "@/lib/utils";

const LEVEL_NAMES: Record<Rating, string> = { 1: "Not confident", 2: "Somewhat confident", 3: "Very confident" };

const LEVELS: readonly PillOption<Rating>[] = ([1, 2, 3] as const).map((value) => ({ value, label: LEVEL_NAMES[value] }));

const levelName = (rating: Rating | null): string => (rating === null ? "Not rated" : LEVEL_NAMES[rating]);

const NOTE_TONES: Record<ConfidenceResult["call"], string> = {
  calibrated: "text-pencil-soft",
  overconfident: "text-not-quite",
  underconfident: "text-solved",
};

const HEADING = "text-3xl font-semibold";

function Frame({ children }: { children: ReactNode }) {
  return (
    <section className="grid max-w-[72ch] gap-4">
      <div className="text-label text-pencil-soft">Confidence Check</div>
      {children}
    </section>
  );
}

function Onward({ homework, earned }: { homework: AssignmentView; earned: number }) {
  const next = nextStep(homework);
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <XpSource earned={earned}>
        <Button asChild>
          <Link to={stepPath(homework.id, next)}>{next.kind === "confidence" || next.kind === "problem" ? "Next" : next.label}</Link>
        </Button>
      </XpSource>
    </div>
  );
}

function Results({ homework, results, earned }: { homework: AssignmentView; results: readonly ConfidenceResult[]; earned: number }) {
  const head = "h-auto px-0 py-1.5 pr-3 text-sm font-bold whitespace-normal text-pencil-soft";
  const cell = "px-0 py-2.5 pr-3 align-top whitespace-normal";
  return (
    <Frame>
      <h1 className={HEADING}>How your confidence compares with your work</h1>
      <Table className="text-base">
        <TableHeader>
          <TableRow className="border-b-2 border-pencil hover:bg-transparent">
            <TableHead className={head}>Question type</TableHead>
            <TableHead className={head}>Before</TableHead>
            <TableHead className={head}>Now</TableHead>
            <TableHead className={head}>Your work</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {results.map((r) => (
            <TableRow key={r.skill} className="hover:bg-transparent">
              <TableCell className={cell}>{r.label}</TableCell>
              <TableCell className={cell}>{levelName(r.start)}</TableCell>
              <TableCell className={cell}>{levelName(r.end)}</TableCell>
              <TableCell className={cell}>
                {r.evidenceText}
                <span className={cn("mt-1 block text-sm", NOTE_TONES[r.call])}>{r.note}</span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Onward homework={homework} earned={earned} />
    </Frame>
  );
}

function Saved({ homework, ratings, earned }: { homework: AssignmentView; ratings: Ratings; earned: number }) {
  return (
    <Frame>
      <h1 className={HEADING}>How confident do you feel?</h1>
      <p>You'll rate these again at the end and see how your confidence compares with your work.</p>
      <ul className="grid gap-1.5">
        {homework.skills.map((skill) => (
          <li key={skill.id} className="flex justify-between gap-4 border-b py-1.5">
            <span>{skill.label}</span>
            <strong>{levelName(ratings[skill.id] ?? null)}</strong>
          </li>
        ))}
      </ul>
      <Onward homework={homework} earned={earned} />
    </Frame>
  );
}

interface RatingFormProps {
  homework: AssignmentView;
  stage: ConfidenceStage;
  saving: boolean;
  onSave: (ratings: Ratings) => void;
}

function RatingForm({ homework, stage, saving, onSave }: RatingFormProps) {
  const [ratings, setRatings] = useState<Ratings>({});

  const save = (e: FormEvent): void => {
    e.preventDefault();
    const missing = homework.skills.find((skill) => ratings[skill.id] === undefined);
    if (missing) toast(`Rate your confidence with ${missing.label}.`);
    else onSave(ratings);
  };

  return (
    <Frame>
      <h1 className={HEADING}>{stage === "start" ? "How confident do you feel?" : "How confident do you feel now?"}</h1>
      <p>
        {stage === "start"
          ? "Rate how confident you feel about each kind of problem in this homework. At the end you'll rate them again and see how your confidence compares with your work."
          : "You've finished every problem. Rate each kind of problem again, then see how your confidence compares with your work."}
      </p>
      <form onSubmit={save} className="grid gap-4">
        <div className="grid gap-3.5">
          {homework.skills.map((skill) => (
            <PillRadio
              key={skill.id}
              legend={skill.label}
              legendClassName="mb-1.5 w-full font-bold"
              options={LEVELS}
              value={ratings[skill.id] ?? null}
              onChange={(rating) => {
                setRatings((current) => ({ ...current, [skill.id]: rating }));
              }}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="submit" disabled={saving}>
            Save my ratings
          </Button>
        </div>
      </form>
    </Frame>
  );
}

function ConfidenceCheck({ homework, stage, confidence }: { homework: AssignmentView; stage: ConfidenceStage; confidence: ConfidenceView }) {
  const rate = useRateConfidence(homework.id, stage);
  const earned = rate.data?.earned ?? 0;
  const check = confidence[stage];
  switch (check.status) {
    case "done":
      return "results" in check ? <Results homework={homework} results={check.results} earned={earned} /> : <Saved homework={homework} ratings={check.ratings} earned={earned} />;
    case "open":
      return (
        <RatingForm
          homework={homework}
          stage={stage}
          saving={rate.isPending}
          onSave={(ratings) => {
            rate.mutate(ratings);
          }}
        />
      );
    case "skipped":
    case "locked":
      return <Navigate to={paths.homework(homework.id)} replace />;
    default:
      return assertNever(check);
  }
}

const isStage = (value: string): value is ConfidenceStage => value === "start" || value === "end";

export function ConfidencePage() {
  const stage = useRouteParam("stage");
  const homework = useHomework();
  if (!isStage(stage) || !homework.confidence) return <Navigate to={paths.homework(homework.id)} replace />;
  return <ConfidenceCheck key={stage} homework={homework} stage={stage} confidence={homework.confidence} />;
}
