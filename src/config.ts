import { homedir } from "node:os";
import { join } from "node:path";

/** All learner state lives here, outside the repo, so nothing personal is ever committed. */
export const APP_HOME = process.env.PROXIMITY_TUTOR_HOME ?? join(homedir(), ".proximity-tutor");

/** An empty working directory for the CLIs, so no project CLAUDE.md or `.opencode/` config is picked up. */
export const WORKDIR = join(APP_HOME, "workspace");
export const UPLOADS = join(WORKDIR, "uploads");

export const DEFAULTS = {
  claude: { model: "opus" },
  opencode: {
    agent: "plan",
    // Free OpenCode models rotate, so the runner takes the first of these that is on offer.
    // Ranked by `npm run compare:opencode` on 2026-10-24: protocol adherence, then speed.
    preferredModels: ["opencode/beam-free", "opencode/nemotron-3.5-super-vl-free", "opencode/deepseek-v4.1-flash-free"],
    /** Free models that read an attached PDF in the same comparison. */
    fileReadingModels: ["opencode/beam-free", "opencode/nemotron-3.5-super-vl-free", "opencode/nemotron-3-ultra-free"],
  },
  codex: { model: undefined as string | undefined },
};
