# Proximity Tutor

A local, gamified Socratic calculus tutor (CS6460 project). A TypeScript server serves a browser GUI and drives the learner's own logged-in AI CLI (Claude Code, opencode, or Codex) headlessly, so no API keys or hosting are needed. Design and rationale: `~/dev/gatech/edu/PLAN-technology.md`. Decisions, deadlines, current state, and next steps: `CONTEXT.md` (read it first in a new session, and update it when something changes).

## Rules

- **The user makes all git commits and pushes.** Never run `git commit`, `git push`, or anything that creates commits or changes remotes. Suggest a commit message when a change is ready.
- **Zero dependencies.** No npm packages. Use Node built-ins (`node:http`, `node:sqlite`, `node:child_process`, `node:test`). Browser-side libraries (e.g. KaTeX) load from a CDN.

## Layout

- `src/server.ts`: local HTTP server (127.0.0.1 only) serving `public/` and the JSON API. `public/app.ts` is type-stripped on the fly for the browser.
- `src/tutor/`:
  - `policy.ts`: the per-problem state machine: attempt first, three free hints (open right away: `HINT_WAIT_MS` is 0; a nonzero wait would count from the problem opening or the last answer), answer-last reveal, then one optional explain-back (sending or skipping it finishes the problem; only sending earns XP). Transfer Checks (kind `check`) are separate problems: one per question type, listed as a "TC" line after that type's last problem and opened once the type is done; no hints, up to three fresh variants. Review problems get one unassisted try. Discussion problems (no definite answer, e.g. opinion questions) sit outside the game: Socratic replies only, then "Mark as done".
  - `xp.ts`: rewards correct answers (more without hints), explanations, transfer solves, reviews, reaching a goal (50), and reflections. Wrong or unfinished answers earn nothing, and hints never cost XP (TA decisions).
  - `bkt.ts`: mastery per skill (question type), shown as 0–100%. Unassisted work counts in full; a correct answer reached with help counts partly (`HELPED_WEIGHTS`); a miss while helped isn't counted.
  - `calibration.ts`: confidence vs. result, with process-level notes on mismatches.
  - `spacing.ts`: in-session spaced review. A finished question type comes back after 2, then 4, then 8 problems of other types; a miss resets the gap. A Transfer Check counts as a review of its type. No closing round: reviews come due only between homework problems. One-type homework has no reviews.
  - `goals.ts`: preset goals checked live (XP and a celebration the moment one is met); a goal the learner writes is self-checked at wrap-up.
  - `moves.ts`: one prompt per move. The extract move flags uploads that aren't homework and questions with no definite answer (`gradable: false` becomes a discussion problem), and sorts the rest into at most 6 question types.
  - `leak.ts`: blocks replies that state unreached results from the private plan.
  - `tutor.ts`: ties these together.
- `src/store.ts`: SQLite via `node:sqlite` in `~/.proximity-tutor/tutor.db`.
- `src/runners/`: one runner per CLI, plus `registry.ts`, which picks the rotating free opencode model at startup.

## Prompting lessons

- **Keep the system prompt identical on every turn.** Claude Code records a conversation's system prompt on its first request and reuses it verbatim on every `--resume` (`--system-prompt-snapshot`, on by default), silently ignoring new text. Per-turn context (problem, private plan, the move's instructions) goes in the message; see `tutorRequest` in `moves.ts`.
- Structured replies put the model's reasoning field before any score. With `score` first, Opus once praised an explanation while scoring it 1.
- Hints diagnose before they help: `HINT_SCHEMA` puts a `gap` field (what the student is missing) before `tutor_message`, and the request carries the misconceptions already noted. Hints never ask questions; only "Not Quite" replies do.
- The solution (`revealRequest`) is sent only when the student clicks Show Solution, in a fixed compact layout: numbered steps (math, then a reason under 12 words), "Watch out:", "Key idea:". Tutor notes render with `white-space: pre-line`, so line breaks matter.
- Schemas must satisfy OpenAI strict mode, because Codex uses it: every property is required, and optional fields are made nullable.

## TypeScript without a build step

Node 24 runs `.ts` files directly by stripping types, so only erasable syntax works:
- no `enum`, `namespace`, or constructor parameter properties;
- type-only imports must use `import type`;
- relative imports include the `.ts` extension.

## Headless CLI behavior (verified 2026-10-24)

- **Claude Code (`claude -p`).**
  - `--strict-mcp-config` cuts each call from ~27k to <1k context tokens.
  - `--setting-sources local` keeps the user's own `CLAUDE.md` out of the tutor.
  - `--tools ""` disables tools; use `--tools Read` only when the learner uploads a file, kept inside the workdir.
  - `--json-schema` returns `structured_output`.
  - Start a session with `--session-id <uuid>`; continue it with `--resume <uuid>`.
  - Unset `CLAUDECODE` when spawning from inside Claude Code.
  - `--bare` is unusable: it skips the OAuth login.
- **opencode.**
  - Free-tier models return 403 for custom agents, so use the built-in read-only `plan` agent and send the tutor instructions inside each message.
  - A `.opencode/` folder in the workdir triggers a silent `npm install`; avoid it.
  - In `opencode run`, put the message before `-f`, because `-f` takes multiple files.
  - The free `nemotron-3.5-lightning-free` model cannot read PDFs.
- **Codex (`codex exec`, codex-cli 0.164.0).**
  - New session: `exec --sandbox read-only --json --skip-git-repo-check --ignore-user-config [--output-schema FILE] PROMPT`.
  - Later turns: `exec resume ... <id> PROMPT`; `resume` takes no `--sandbox` flag.
  - Images: pass them as `--image=FILE`, because the multi-value `-i` swallows the prompt.
  - The flags are verified from `--help`. The JSONL event shapes need a live check after `codex login`.
- **JSON retry.** Runners without enforced structured output (opencode, Codex) retry once, in the same session, when a reply should be JSON but isn't (`src/runners/retry.ts`).
- **Default Claude model:** `opus` (TA's choice).

## Commands

- `npm test`: unit tests, no model calls.
- `npm run spike`: live three-turn tutoring check against each installed CLI (uses the learner's quota).
- `npm run compare:opencode`: the same check on every free OpenCode model, plus a PDF-reading probe.
