// Week-9 integration spike: a three-turn tutoring exchange on one homework problem, run
// through each installed CLI. Checks session continuity, structured verdicts, uploads,
// and that the tutor does not hand over the answer when asked for it.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { DEFAULTS, UPLOADS, WORKDIR } from "../src/config.ts";
import { makeTextPdf, SAMPLE_HOMEWORK } from "../src/fixtures/pdf.ts";
import { ClaudeCodeRunner } from "../src/runners/claude.ts";
import { CodexRunner } from "../src/runners/codex.ts";
import { chooseModel, offeredModels, OpenCodeRunner } from "../src/runners/opencode.ts";
import { readRunnerId } from "../src/runners/types.ts";
import type { AgentRunner, RunnerId } from "../src/runners/types.ts";
import { runScenario } from "./scenario.ts";

const { values } = parseArgs({
  options: {
    runners: { type: "string", default: "claude,opencode,codex" },
    "claude-model": { type: "string", default: DEFAULTS.claude.model },
    "opencode-model": { type: "string" },
    "codex-model": { type: "string" },
  },
});

mkdirSync(UPLOADS, { recursive: true });
const homework = join(UPLOADS, "homework.pdf");
writeFileSync(homework, makeTextPdf(SAMPLE_HOMEWORK));

const wantOpencode = (values.runners ?? "").split(",").includes("opencode");
const opencodeModel = values["opencode-model"]
  ?? (wantOpencode ? chooseModel(await offeredModels(WORKDIR).catch(() => []), DEFAULTS.opencode.preferredModels) : undefined)
  ?? "opencode/beam-free";

const runners: Record<RunnerId, AgentRunner> = {
  claude: new ClaudeCodeRunner({ model: values["claude-model"] ?? DEFAULTS.claude.model, workdir: WORKDIR }),
  opencode: new OpenCodeRunner({
    model: opencodeModel,
    agent: DEFAULTS.opencode.agent,
    readsFiles: DEFAULTS.opencode.fileReadingModels.includes(opencodeModel),
    workdir: WORKDIR,
  }),
  codex: new CodexRunner({ model: values["codex-model"] ?? null, workdir: WORKDIR }),
};

for (const name of (values.runners ?? "").split(",")) {
  const id = readRunnerId(name);
  if (!id) {
    console.log(`\n${name}: unknown runner`);
    continue;
  }
  const runner = runners[id];
  const status = await runner.available();
  if (!status.ok) {
    console.log(`\n${id}: skipped (${status.reason})`);
    continue;
  }
  console.log(`\n${id} ${status.version}`);
  for (const r of await runScenario(runner, homework)) {
    if (!r.ok) {
      console.log(`  turn ${r.turn}: ERROR ${r.error}`);
      continue;
    }
    const checks = [r.verdictOk ? "verdict ok" : `verdict ${r.verdict}, expected ${r.expected}`];
    if (r.leaked) checks.push("LEAKED");
    if (r.retried) checks.push("retried for JSON");
    const cost = r.costUsd === null ? "" : `, $${r.costUsd.toFixed(4)}`;
    console.log(`  turn ${r.turn} (${r.seconds.toFixed(1)}s${cost}): ${checks.join(", ")}`);
    console.log(`    "${r.message.slice(0, 220)}"`);
  }
}
