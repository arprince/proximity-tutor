import { oneOf } from "../narrow.ts";

export const RUNNER_IDS = ["claude", "opencode", "codex"] as const;
export type RunnerId = (typeof RUNNER_IDS)[number];

export const readRunnerId = (value: unknown): RunnerId | null => oneOf(value, RUNNER_IDS);

/** A JSON Schema; only its JSON form matters, so its fields aren't modeled. */
export type JsonSchema = { [key: string]: unknown };

export interface TurnRequest {
  /** Runner-native session id from an earlier turn; null starts a new session. */
  sessionId: string | null;
  /** Tutor instructions for this turn. */
  system: string;
  /** What the learner said or did. */
  message: string;
  /** Absolute paths of uploaded files, kept inside the runner's workdir. */
  files: readonly string[];
  /** JSON Schema the reply should follow, or null for free text. */
  schema: JsonSchema | null;
}

export interface TurnResult {
  sessionId: string;
  /** The model's reply as text. */
  text: string;
  /** The parsed reply, when a schema was requested; undefined when the reply had no JSON. */
  data: unknown;
  durationMs: number;
  /** Only Claude Code reports a cost. */
  costUsd: number | null;
  /** True when the first reply wasn't valid JSON and the runner had to ask again. */
  retried: boolean;
}

export type Availability = { ok: true; version: string } | { ok: false; reason: string };

export type RunnerStatus = Availability & { id: RunnerId; label: string };

export interface AgentRunner {
  readonly id: RunnerId;
  /** Whether the model can read uploaded files itself. */
  readonly readsFiles: boolean;
  available(): Promise<Availability>;
  turn(req: TurnRequest): Promise<TurnResult>;
}
