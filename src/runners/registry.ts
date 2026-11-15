import { DEFAULTS, WORKDIR } from "../config.ts";
import { assertNever } from "../narrow.ts";
import { ClaudeCodeRunner } from "./claude.ts";
import { CodexRunner } from "./codex.ts";
import { chooseModel, offeredModels, OpenCodeRunner } from "./opencode.ts";
import { detect } from "./process.ts";
import { RUNNER_IDS } from "./types.ts";
import type { AgentRunner, RunnerId, RunnerStatus } from "./types.ts";

export const RUNNER_LABELS: Record<RunnerId, string> = {
  claude: "Claude Code",
  opencode: "opencode",
  codex: "Codex",
};

export async function createRunner(id: RunnerId): Promise<AgentRunner> {
  switch (id) {
    case "claude":
      return new ClaudeCodeRunner({ model: DEFAULTS.claude.model, workdir: WORKDIR });
    case "codex":
      return new CodexRunner({ model: null, workdir: WORKDIR });
    case "opencode": {
      const offered = await offeredModels(WORKDIR).catch(() => []);
      const model = chooseModel(offered, DEFAULTS.opencode.preferredModels) ?? DEFAULTS.opencode.preferredModels[0];
      return new OpenCodeRunner({
        model,
        agent: DEFAULTS.opencode.agent,
        readsFiles: DEFAULTS.opencode.fileReadingModels.includes(model),
        workdir: WORKDIR,
      });
    }
    default:
      return assertNever(id);
  }
}

const STATUS_TTL_MS = 30_000;
let statuses: { at: number; value: Promise<RunnerStatus[]> } | null = null;

/**
 * Which AI tools are installed. Each check starts all three CLIs and the page asks after every
 * action, so the answer is kept briefly; switching tools checks that one again anyway.
 */
export function runnerStatuses(): Promise<RunnerStatus[]> {
  if (!statuses || Date.now() - statuses.at > STATUS_TTL_MS) statuses = { at: Date.now(), value: checkRunners() };
  return statuses.value;
}

/** Each runner's CLI is named after the runner. */
function checkRunners(): Promise<RunnerStatus[]> {
  return Promise.all(RUNNER_IDS.map(async (id) => ({ id, label: RUNNER_LABELS[id], ...(await detect(id, WORKDIR)) })));
}
