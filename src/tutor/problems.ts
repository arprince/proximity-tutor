import type { Problem } from "../store.ts";

/** The problems that count in the game: everything but discussion questions. */
export function scoredProblems(problems: Problem[]): Problem[] {
  return problems.filter((p) => p.kind === "homework");
}

export function allDone(problems: Problem[]): boolean {
  return problems.every((p) => p.state.phase === "done");
}
