import { DEFAULTS, WORKDIR } from "../config.ts";
import { ClaudeCodeRunner } from "./claude.ts";
import { CodexRunner } from "./codex.ts";
import { chooseModel, offeredModels, OpenCodeRunner } from "./opencode.ts";
import type { AgentRunner, Availability, RunnerId } from "./types.ts";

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
      return new CodexRunner({ model: DEFAULTS.codex.model, workdir: WORKDIR });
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
  }
}

export async function runnerStatuses(): Promise<(Availability & { id: RunnerId; label: string })[]> {
  const ids = Object.keys(RUNNER_LABELS) as RunnerId[];
  const runners = [new ClaudeCodeRunner({ model: DEFAULTS.claude.model, workdir: WORKDIR }), new OpenCodeRunner({ model: "", workdir: WORKDIR }), new CodexRunner({ workdir: WORKDIR })];
  const statuses = await Promise.all(runners.map((r) => r.available()));
  return ids.map((id, i) => ({ id, label: RUNNER_LABELS[id], ...statuses[i] }));
}
