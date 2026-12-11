# Proximity Tutor

A local, gamified Socratic calculus tutor (CS6460 project). A TypeScript server serves a browser GUI and drives the learner's own logged-in AI CLI (Claude Code, opencode, or Codex) headlessly, so no API keys or hosting are needed. Design and rationale: `~/dev/gatech/edu/PLAN-technology.md`. Decisions, deadlines, current state, and next steps: `CONTEXT.md` (read it first in a new session, and update it when something changes).

## Rules

- **The user makes all git commits and pushes.** Never run `git commit`, `git push`, or anything that creates commits or changes remotes. Suggest a commit message when a change is ready.
- **The server has zero runtime dependencies.** Use Node built-ins (`node:http`, `node:sqlite`, `node:child_process`, `node:test`). Everything npm provides is a devDependency for building the browser app, pinned to an exact version (`.npmrc` has `save-exact`), so `npm start` needs only Node and a built `dist/`.
- **Ask before adding a package.** That includes what `npx shadcn add` pulls in.
- **Strict, deterministic typing.** No `any`, no `as unknown as`, no non-null `!`, no `@ts-ignore`. Model each set of cases as a union and end switches with `assertNever`. The compiler options are in `tsconfig.base.json`; `npm run typecheck` must pass.
  - **Read untyped values once, at the boundary.** Model replies, CLI output, request bodies, and database rows come in as `unknown` (`parseJson` in `src/narrow.ts` is the server's only `JSON.parse`) and are read into strict types right there, so nothing past the boundary needs a cast, `?.`, or a fallback.
  - **A closed set is an `as const` list with its type derived from it** (`VERDICTS`, `RUNNER_IDS`, `GOAL_IDS`…), so a value read from JSON is checked with `oneOf` against the same list the compiler uses.
  - **Absence is `null`**, not `undefined` or an optional field, except React props with defaults and the store's patch argument. Fields that depend on each other are one union, not several nullables.
- **Tailwind for all styling, and no direct DOM manipulation.** Components render from state, and `test/code-rules.test.ts` enforces it. See "Browser app".

## Layout

- `install.sh` (macOS, Linux), `install.ps1` with `install.cmd` to double-click (Windows), and `start.sh` / `start.cmd`: the student's install. The installer uses Node.js 24+ from PATH, or downloads a private copy into `.node/` (nodejs.org, SHA-256 checked, no admin), then runs `npm ci` and the build unless `dist/` is newer than its sources, and lists the AI tools found. Wherever the direct install can't finish, it offers Docker if Docker runs (`--docker` / `-Docker` goes straight there). The start scripts run directly when Node and `dist/` are there, else the Docker image. The PowerShell is written for Windows PowerShell 5.1; `.cmd` files must keep CRLF endings (`.gitattributes`).
- `Dockerfile`: the fallback image. It builds on `ubuntu:24.04` by running `install.sh --yes`, then installs the three AI tools at the verified versions (`ARG`s). It starts on opencode (`PROXIMITY_TUTOR_RUNNER`), and the server listens on `0.0.0.0` inside, published on the host's 127.0.0.1 only. The `proximity-tutor-home` volume keeps logins and learner data; `start.sh --login claude|codex` logs in inside it.
- `src/server.ts`: local HTTP server (127.0.0.1 only; `--host` exists only for Docker) serving the JSON API and the built page from `dist/`. `STATIC_PATH` is the path guard for `dist/assets/`, and `PAGE_PATH` sends every page URL to `index.html`, because the page routes itself. If `dist/` is missing, those URLs say to run the installer.
  - Pasted homework is capped at 20,000 characters and each answer at 4,000 (`MAX_HOMEWORK_CHARS`, `MAX_ANSWER_CHARS`), because prompts reach the AI tool on its command line and Windows caps that near 32,000 characters.
  - `plainFailures` wraps the runner: a failed AI call (timeout, expired login, a model that's gone) becomes a 502 with one plain sentence and the tool's own short reason, never a raw 500.
- `src/tutor/`:
  - `tutor.ts`: the `Tutor` class, the server's one way in. Its methods are the learner's moves; homework-wide work lives in the modules below as plain functions over the store.
  - `policy.ts`: the per-problem state machine: attempt first, three free hints that fade (`HINT_WAITS`: open right away while the question type's skill bar is at or below 50%, and once it's above, a minute after the problem opens or the learner's latest work anywhere in the homework, whichever is later; see `waitStart` in `problem-view.ts`), answer-last reveal, then an optional explain-back only if the learner made a mistake on the way (an incorrect attempt) or was shown the solution. A first-try solve finishes the problem. Sending or skipping the explanation finishes it too, except that an off-topic explanation gets one more try. Only sending earns XP. Transfer Checks (kind `check`) are separate problems: one per question type, listed as a "TC" line after that type's last problem and opened once the type is done; no hints, up to three fresh variants, and a pass is explained (what carried over). Review problems get one unassisted try. Discussion problems (no definite answer, e.g. opinion questions) sit outside the game: Socratic replies only, then "Mark as done".
  - `turn.ts`: one tutoring turn: `say` (with the leak guard) and `record`. `leak.ts` finds replies that state unreached results from the private plan.
  - `moves.ts`: one prompt per move, each a `TutorTurn` that carries the reader for its reply (`replies.ts`). The extract move flags uploads that aren't homework and questions with no definite answer (`gradable: false` becomes a discussion problem), and sorts the rest into at most 6 question types. `prompt.ts` holds the fixed system prompt. `extraction.ts` reads the extract reply into homework.
  - `checks.ts`, `reviews.ts`, `confidence.ts`, `goals.ts`: the homework-level features: Transfer Check slots; in-session review; Confidence Checks; preset goals checked live (XP and a celebration the moment one is met). Goals are presets only; a goal a learner wrote before that is still self-checked at wrap-up.
  - `spacing.ts`: review gaps. A finished question type comes back after 2, then 4, then 8 problems of other types; a miss resets the gap. A Transfer Check counts as a review of its type. No closing round: reviews come due only between homework problems. One-type homework has no reviews.
  - `xp.ts`: rewards correct answers (more without hints, plus `firstTry` for no mistakes), explanations, transfer solves, reviews, reaching a goal (50), and reflections. Wrong or unfinished answers earn nothing, and hints never cost XP (TA decisions).
  - `reflection.ts`: the wrap-up reflection is graded by the tutor in three parts, each with its own XP: something specific from this homework, a cause the learner controls, and a plan for next time. A revision earns only the parts no earlier reflection met.
  - `lesson.ts`: lesson notes per question type, teaching and context only, in six parts grounded in the course (see its header). They're written once (`lessonRequest`), kept in `skills.lesson` with an outline version (raise `LESSON_VERSION` when the parts change), and every line that states a result from the homework's private plans is dropped each time they're shown.
  - `explanation.ts`: an explanation is scored on SOLO (M5-03). A real try earns 2, then each level reached earns its part: a key idea (unistructural, 2), the steps (multistructural, 3), why the method works (relational, 4), and where else it applies (extended abstract, 4). Only correct ideas count toward a level; slips of notation don't lower it. A first-try solve earns what a full explanation does (15), so a deliberate mistake never pays.
  - `bkt.ts`: mastery per skill (question type), shown as a bar with no number. Unassisted work counts in full; a correct answer reached with help counts partly (`HELPED_WEIGHTS`); a miss while helped isn't counted.
  - `calibration.ts`: confidence vs. result. Answers are counted toward a score with no note after them; only the closing Confidence Check adds notes (TA decision, reaffirmed Nov 15 after briefly adding a note for answers marked certain that were wrong).
  - `assignment.ts`, `problem-view.ts`: build what the browser sees, including the homework's progress and XP out of the most it can pay. `views.ts` holds those shapes, shared with the browser through `web/src/lib/types.ts`. It may import only modules that never import the store, since the browser type-checks everything it reaches.
- `src/store.ts`: SQLite via `node:sqlite` in `~/.proximity-tutor/tutor.db`. `store/records.ts` holds the record types and reads every row into them (events are the `ProblemEvent` union; old rows get defaults; unknown kinds are dropped), `store/schema.ts` the schema and in-place migration.
- `src/runners/`: one runner per CLI, plus `registry.ts`, which picks the rotating free opencode model at startup and keeps tool checks for 30 seconds. On Windows, `windowsLaunch` in `process.ts` finds a CLI through PATH and PATHEXT and runs an npm `.cmd` launcher as the Node script it points to: spawn can't start a `.cmd` without cmd.exe, and cmd.exe cuts a prompt at its first line break.
- `web/`: the browser app (React, Vite, Tailwind, shadcn/ui), which builds to `dist/`. See "Browser app".
- `test/fixtures.ts`: shared fake runner and helpers. Server tests must stay flat in `test/`, because `npm test` runs `test/*.test.ts`. Browser tests sit beside what they test in `web/src/`; `routes/app.test.tsx` drives the real routes and cache against a stubbed `api`.

## Browser app

It's written the way a React developer would expect, so reach for the library's way before writing a helper.

- `web/src/router.tsx`: **every screen is a URL.** Refresh, the back button, and deep links work because nothing about the current screen lives in memory. `lib/paths.ts` builds the links, and `stepPath` turns a `NextStep` into one, so moving on is a `<Link>`. `/homework/:id` picks up where the learner left off with `<Navigate>`.
- `web/src/api/`: **server data lives in TanStack Query**, never in component state or a store. `client.ts` is the only place that calls `fetch`; `queries.ts` is what the page reads; `mutations.ts` is what it changes, as hooks; `query-client.ts` turns off retries (tutor replies spend quota) and makes every failed mutation a toast. Data stays fresh until a mutation replaces it, because this page is the only writer.
- `web/src/routes/`: one component per route, each loading its own data. Screens suspend on `useSuspenseQuery`, and `hooks/use-route-data.ts` holds the URL and data hooks. A failed read reaches the route's `errorElement`, inside the homework layout so the list stays usable.
- `web/src/components/`: `problem/` holds the parts of a problem and `ui/` is shadcn/ui, copied in and ours to edit. `web/src/lib/`: `homework.ts` holds the list order and `nextStep`; `math.ts` splits text into prose and LaTeX; `types.ts` re-exports the server's view types.
- **Suspense during navigation.** The router navigates in a transition, which keeps the old screen up instead of showing a fallback, unless the boundary is new. A boundary that must show its fallback between two URLs of the same route needs a `key` (see `ProblemPage`).
- **Opening a Transfer Check or review is a query, not a mutation.** The server's start routes return the one in progress or write one, so `/checks/:skill` and `/reviews/:skill` are safe to load twice. `variantQuery` is never cached, because a finished review's next round is a new problem.
- **Moves.** `useProblemMove` keeps the pending move in the mutation cache, so a learner can leave a problem during a reply and come back to the loading note. Actions that can't happen mid-reply (restart, adding homework) ask `useIsTutorBusy`.
- **Local state stays local.** Each `AnswerForm` owns its draft, and each phase renders its own form, so a draft survives a hint or a failed send and never carries over to another step. Dialogs and menus hold their own open state. A skipped goal is in `sessionStorage` (`lib/goal-skips.ts`).
- **The homework bars** (`components/homework-meters.tsx`) are fixed to the very bottom of the screen (even on a short page), as wide as the page content. They show progress through the list and XP out of the most the homework can pay, both from the server. The toaster's bottom offset keeps toasts above them.
- **The homework list runs G, C, 1, 2, TC, R, …, C, ★.** G is the goal (it leads to the goal page until one is set), and ★ is the wrap-up, filled in once every item above it is done. G, C, and ★ are ink blue; TC and R take their question type's color. R is a review: a due one sits before the next unfinished problem. The server projects upcoming ones (`projectReviews` in `reviews.ts`) by playing the rest of the homework forward in list order, assuming each review and Transfer Check goes well, so R lines show from the start ("Opens after problem N") and move as the learner works. Progress counts G (once a goal is set), both Cs, the problems, and the Transfer Checks; not R or ★.
- **`components/criteria-list.tsx`** shows graded parts with their XP: the standard before grading, then a ✓ or a red X. Explanations and reflections both use it.
- **Rewards belong to what earned them.** New transcript entries animate because they weren't there when the transcript opened; a pop-up removes itself on `onAnimationEnd`; buttons that earn XP wrap in `XpSource`. Only the gold star and its confetti are page-wide, in `components/celebrations.tsx` behind `useCelebrate`. Confetti is kept for a reached goal and the wrap-up of a finished homework, so it keeps meaning something. A failure toast lasts sonner's 4 seconds unless a mutation sets `meta.errorToastMs` (adding homework uses 2.5, and its dialog clears the toast on any edit). Only the answer box's focus and the loading note's scroll use a ref.
- **A faded hint counts down.** The view's `hint` is `none`, `open`, or `waiting` with `opensAt`; the hint button shows the time left (`hooks/use-seconds-until.ts`) and is keyed by `opensAt`, so a new wait starts a new count.
- **Question type colors** (`lib/type-colors.ts`, `components/type-swatch.tsx`): each type takes one of six colors (`--type-1`…`--type-6` in `index.css`, light and dark) by its place in the homework's list of types. An element marked `data-type` gets its color as `--type`, used as `bg-(--type)`. The skills rail is the key (a square per name, bars filled in the type's color); the homework list puts a stripe on each problem, Transfer Check, and review row of that type, and colors the TC and R marks to match (a row's `data-type` sets `--type`, which falls back to ink), and a problem row's accessible name includes the type. Discussion questions have no type. Blue, green, red, and gold stay reserved for current, solved, Not Quite, and XP.
- **Lesson notes** (`components/lesson-notes.tsx`) are closed until opened, and stay open across problems. On a `wide:` screen (1440px, in `index.css`) they're a column right of the work and the homework page widens (`NOTES_WIDTH`, also used by the bars); otherwise they sit above it. Only the open type's notes are read, and they're read again each time they're shown. They're put away on Transfer Checks and reviews.
- **Animations** are keyframes in `@theme` in `index.css`, used as `animate-*` utilities. Tailwind centers with the `translate` property, so keyframes on a centered element must not set X themselves.
- **Fonts and KaTeX are bundled**, so the page works with no CDN.
- **Adding shadcn components:** `npx shadcn@latest add` must be run from `web/`. It rewrote `@/lib/utils` imports to an unrelated npm package named `cn`, and added `next-themes` and a nested `web/package.json`. Fix the imports back and remove those afterward.
- **Bad input displays safely.** `body` has `wrap-anywhere`, so a pasted URL or an answer with no spaces wraps instead of widening the page; a displayed formula wider than its column scrolls inside itself (`.katex-display` in `index.css`). Math KaTeX can't read is shown as written, as plain text, rather than KaTeX's red error source (`renderTex` returns null). Problem numbers a model copies into statements ("1. …") are stripped when homework is read (`OWN_NUMBER` in `extraction.ts`).
- **`cn()` knows our custom font sizes** (`text-caption`, `text-label`) through `extendTailwindMerge`. A new size must be added there, or `tailwind-merge` takes it for a color and drops a real color beside it.

## Prompting lessons

- **Keep the system prompt identical on every turn.** Claude Code records a conversation's system prompt on its first request and reuses it verbatim on every `--resume` (`--system-prompt-snapshot`, on by default), silently ignoring new text. Per-turn context (problem, private plan, the move's instructions) goes in the message; see `tutorRequest` in `moves.ts`.
- Structured replies put the model's reasoning field before any score. With `score` first, Opus once praised an explanation while scoring it 1. `EXPLAIN_SCHEMA` is `assessment`, `engaged`, `error`, `score`, `tutor_message`, so taking part and right math are judged apart from understanding.
- Hints diagnose before they help: `HINT_SCHEMA` puts a `gap` field (what the student is missing) before `tutor_message`, and the request carries the misconceptions already noted. Hints never ask questions; only "Not Quite" replies do.
- Hints are written to be read once by someone stuck (`HINT_RULES`, Dec 10). Each one points to the spot in the student's work, glosses any term, and adds something no earlier reply said. The page labels the levels "The Idea", "The Rule", and "A Simpler Example" (`HINT_KINDS` in `transcript.tsx`), so `HINT_GUIDANCE` must keep each level that kind of help. The example is capped at four steps, each line's math complete: uncapped, one run wrote a half-finished exponent.
- The solution (`revealRequest`) is sent only when the student clicks Show Solution, in a fixed compact layout: numbered steps (math, then a reason under 12 words), "Watch out:", "Key idea:". Tutor notes render with `white-space: pre-line`, so line breaks matter.
- Homework, Transfer Checks and reviews share one grading standard (`VERDICT_RULES` in `moves.ts`). A right final answer with no work shown is `correct`, even when the sheet says "show your work": with "correct only with valid reasoning", a bare `20x^3` was graded `partial`, shown as Not Quite, and lost the first-try credit (Nov 24).
- Schemas must satisfy OpenAI strict mode, because Codex uses it: every property is required, and optional fields are made nullable.

## TypeScript on the server

The server has no build step. Node 24 runs `.ts` files directly by stripping types, so only erasable syntax works:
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
  - `opencode models opencode` on a first run lists the copy bundled with opencode, which can name models that are gone ("Unexpected server error" on every turn). `offeredModels` passes `--refresh` (Dec 8). `beam-free` had left the live list by then.
  - Free models sometimes hang past the 120-second turn limit; a retry usually answers in seconds.
  - **The free tier has a usage limit.** About an hour of automated testing (well over 100 turns) hit it on Dec 8: "Free usage limit reached… subscribe to OpenCode Go". opencode then retries silently and every turn hangs until our timeout. The reason appears only in `~/.local/share/opencode/log/`, not on stdout or stderr, so the app's timeout message for opencode names the limit as the likely cause.
- **Codex (`codex exec`, codex-cli 0.164.0).**
  - New session: `exec --sandbox read-only --json --skip-git-repo-check --ignore-user-config [--output-schema FILE] PROMPT`.
  - Later turns: `exec resume ... <id> PROMPT`; `resume` takes no `--sandbox` flag.
  - Images: pass them as `--image=FILE`, because the multi-value `-i` swallows the prompt.
  - The flags are verified from `--help`. The JSONL event shapes need a live check after `codex login`.
- **Installing the CLIs with npm 11.** npm runs a package's install script only when allowed, so the Dockerfile passes `--allow-scripts=@anthropic-ai/claude-code,opencode-ai`. The tools ran without it, but those scripts are the packages' intended setup.
- **JSON retry.** Runners without enforced structured output (opencode, Codex) retry once, in the same session, when a reply should be JSON but isn't (`src/runners/retry.ts`).
- **Default Claude model:** `opus` (TA's choice).

## Commands

- `npm run dev`: the server plus Vite with hot reload; open the address Vite prints.
- `npm run build`: builds `web/` into `dist/`, which `npm start` serves.
- `npm run typecheck`: strict type checks of the server and the browser app.
- `npm test`: server and browser tests, no model calls.
- `npm run spike`: live three-turn tutoring check against each installed CLI (uses the learner's quota).
- `npm run compare:opencode`: the same check on every free OpenCode model, plus a PDF-reading probe.
- `npm run check:bad-input -- --runner opencode|codex|claude`: live bad-input suite (very long, unbroken, word, non-math, opinion, gibberish, HTML, broken LaTeX, Unicode, prompt injection, too-long, wrong and corrupt files, double sends) through its own server and profile; flags crashes, raw errors, and unreadable text, and leaves the homework for a look in the browser (uses quota).
- `./install.sh` / `install.cmd`: the student's install (see Layout); `./install.sh --docker` builds the Docker image.
