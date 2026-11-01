export type RunnerId = "claude" | "opencode" | "codex";

export interface TurnRequest {
  /** Runner-native session id from an earlier turn; omit to start a new session. */
  sessionId?: string;
  /** Tutor instructions for this turn. */
  system: string;
  /** What the learner said or did. */
  message: string;
  /** Absolute paths of uploaded files, kept inside the runner's workdir. */
  files?: string[];
  /** JSON Schema the reply should follow. */
  schema?: Record<string, unknown>;
}

export interface TurnResult {
  sessionId: string;
  /** The model's reply as text. */
  text: string;
  /** The parsed reply, when a schema was requested and the reply matched it. */
  data?: unknown;
  durationMs: number;
  costUsd?: number;
  /** True when the first reply wasn't valid JSON and the runner had to ask again. */
  retried?: boolean;
}

export interface Availability {
  ok: boolean;
  version?: string;
  reason?: string;
}

export interface AgentRunner {
  readonly id: RunnerId;
  /** Whether the model can read uploaded files itself. */
  readonly readsFiles: boolean;
  available(): Promise<Availability>;
  turn(req: TurnRequest): Promise<TurnResult>;
}
