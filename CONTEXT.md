# Project context and session log

Everything needed to pick this work up in a new session. `CLAUDE.md` holds the coding rules and verified CLI behavior; this file holds the why, the history, and what's next. Last updated 2026-12-08.

## Who and what

- The user is a TA for Georgia Tech **CS6460 Educational Technology** (David Joyner), Fall 2026, doing the course project themselves.
- The project is **Proximity Tutor**, named for Vygotsky's zone of proximal development: a local, gamified, Socratic calculus tutor. A browser GUI drives the learner's own logged-in AI command-line tool (Claude Code, opencode, or Codex) headlessly, so it needs no API keys, hosting, or app stores.
- The problem it attacks: students running to AI models that just hand out answers (Bastani et al., 2025: practicing with an answer-giving AI raised practice scores, then lowered unassisted exam scores by 17%).

## Standing rules from the user

- **The user makes all git commits and pushes, as the only author.** Never commit; no co-author trailer. Suggest a commit message when a change is ready.
- **Always ask before installing software.** Never ask before modifying code already tracked by git.
- Never enter credentials or log in for the user. Never read credential files such as `~/.codex/auth.json`.
- Zero npm dependencies (see `CLAUDE.md`).
- Proposal and report LaTeX follows the course's Document Formatting page (JDF template in Overleaf), with citations in `references.bib`.

## Deadlines (Fall 2026 course calendar)

| Week | Dates | Due |
|---|---|---|
| 8 | Oct 12–18 | Project Proposal (Oct 18, done) |
| 9 | Oct 19–25 | Mid-Course Survey (Oct 25) |
| 10 | Oct 26–Nov 1 | **Project Milestone 1: due Nov 2 by 9am** (the calendar lists Nov 1) |
| 12 | Nov 9–15 | Project Milestone 2 (Nov 15) |
| 14 | Nov 23–29 | Project Milestone 3 (Nov 29), Thanksgiving week |
| 15 | Nov 30–Dec 6 | Feature freeze Dec 1 (our plan) |
| 16 | Dec 7–13 | Final Project (Dec 13) |
| 17 | Dec 14–20 | End-of-Course Survey, CIOS |

**Milestone 1 spec:** a video of at most 10 minutes, narrated in the user's own voice. Submit by upload, URL, or a PDF of access instructions, viewable by anyone with a GT account (check in an incognito window). It should:
1. Show the actual work, not a description.
2. Explain the rationale, tied to specific course concepts.
3. Note changes since the proposal.
4. Ask for the specific feedback wanted.

Rubric: demonstration of progress 5 pts, rationale from course principles 3, sufficiency for feedback 2. Peer review is optional and earns participation credit.

## Where everything is

**Course research** (`~/dev/gatech/edu/`):
- `lessons/`: 61 lesson transcripts from Ed Stem course 102602, indexed in `README.md`. The raw JSON is in `raw/cs6460_ed_lessons.json`.
- `notes/`: condensed notes per module (M0–M1, M2, M3, M4, M5, M6–M7). `NOTES.md` is the vocabulary cheat sheet.
- `PLAN-technology.md`: the full plan, v2.
  - §0–0e: proposal drafts.
  - §1: decision log #1–14.
  - §3: architecture.
  - §4: tutoring protocol.
  - §5: gamification.
  - §10: dated timeline.
  - §11: open questions.
- `proposal/*.tex`: the proposal sections for Overleaf (audience-context, learning-technology, learning-experience, learning-assessments, learning-evaluation, timeline) plus `references.bib` (about 31 entries).
  - Some classic papers' bibliographic details came from Claude rather than the course transcripts and were flagged for the user to check.

**Example documents, not canon (user, Dec 11):** the final-project drafts in `~/Desktop/cs6460-final-project/` (Report, Evaluation, Instructions, Assessments, and the submission ZIP) and the Calculus I lesson set in `~/Documents/gatech/edu/calc1-lessons/` (three homeworks, a 27-question Pre-Assessment and Assessment titled "Calculus 1 Lesson 1" with space to justify each answer, and answer keys) are examples. They won't be used going forward, so don't treat them as requirements or keep other work consistent with them.

**Plan summary doc:** <https://claude.ai/code/artifact/72ede4f0-127f-4242-84be-c0cf4c024d59> (Claude Doc "Proximity Tutor — CS6460 Project Plan Summary"; project id `72ede4f0-127f-4242-84be-c0cf4c024d59`). It includes an architecture diagram and a timeline chart on the real dates.

**The app:** `~/dev/proximity-tutor/`.
- Git is initialized with **no commits yet**; everything is untracked.
- Learner data lives in `~/.proximity-tutor/tutor.db`; the AI tools run in `~/.proximity-tutor/workspace`.
- Run it with `npm start` (opens the browser) or `node --disable-warning=ExperimentalWarning src/server.ts` (no new tab). It serves <http://localhost:4747> on 127.0.0.1 only, from the built page in `dist/`. After changing `web/`, run `npm run build`, or use `npm run dev` for hot reloading.

## Proposal status

- All sections are written:
  - abstract;
  - Audience and Context;
  - Learning Technology;
  - Learning Experience;
  - Learning Assessments;
  - Learning Evaluation;
  - Timeline.
- The user assembled them in Overleaf. The timeline table must come before the references.
- The proposal was checked against the rubric. Due dates in the timeline are optional under the spec.
- **Scope set in the proposal timeline:**
  - **Kept:** the policy, the learner model, the GUI, all three AI tools, transfer problems, XP, badges, the review streak, confidence wagers, and "Teach the Duck" as a find-the-error challenge.
  - **Stretch goal:** lessons mode.
  - **Dropped:** the in-chat version, inline panels inside chat apps, and the tangent-line skill.

## Decisions, in order

Proposal-stage decisions are #1–14 in the `PLAN-technology.md` decision log:
- calculus derivatives (about week 1 of a college course);
- no app stores or hosting;
- model-agnostic, with a GUI;
- no answer key: students bring their own problems;
- "answer-last, not answer-never" (more Socratic rather than refusing answers);
- PDF and image upload;
- opencode as the free path;
- learner actions happen in the GUI;
- TypeScript;
- math left to the model;
- built like claude-tutor's dashboard, driving the learner's own CLI;
- "chat" meant Codex;
- the name.

Build-stage decisions (Oct 18–24):
1. Zero dependencies, using Node 24 type stripping. (Since Nov 1 this holds for the server only; see "Browser app rewrite".)
2. Default Claude model is **Opus**.
3. Codex CLI installed with permission (codex-cli 0.164.0, ChatGPT login). It works, but whether the user's plan makes it free is unknown; the user wasn't asked to reveal their plan.
4. **Reward independent attempts instead of penalizing help.** Hints never cost XP.
5. Features 1–4 chosen first (see below).
6. GUI round 1:
   - Skills are generated from each homework at upload time (1–4 per homework, in a per-homework skills table).
   - The sidebar "Add homework" button and the XP tangent-curve image were removed.
   - Three-column layout: skills, then questions, then work.
   - A ☰ settings menu holds the AI tool picker, Add homework, and Restart session (with an on-page confirm).
   - A live hint-unlock countdown.
   - Sureness (confidence) is not preselected; an unrated attempt isn't counted toward calibration.
7. GUI round 2:
   - Loading labels are in title case without the tool name ("Writing a Hint").
   - Earned XP pops up in amber above the entry that earned it, and the header total pulses.
   - Tutor output is as terse as possible (both the system prompt and a per-turn line).
   - A correct answer shows only a green "✓ Correct" marker; the server stores the marker in place of the model's text.
8. Round 3:
   - The hint countdown is in whole minutes ("Hint in 2 min").
   - **One explanation per problem**, which then moves on to the transfer problem. It replaces the old rule of passing at 4/4 or after two tries.
   - **Any explanation earns XP:** 5 for rubric scores 1–2, 10 for 3, and 15 for 4.
9. The runner label is "opencode", no longer "opencode (free)".
10. Round 4 (Oct 29):
    - **Goal rewards.** Preset goals are checked live; reaching one pays 50 XP with a gold-star card, a count-up, confetti and a notification. A goal the learner writes is self-checked at wrap-up (Zimmerman's self-evaluation step). Presets: finish every problem, solve one without hints, pass a Transfer Check, explain one answer with connected reasoning.
    - **Transfer Check shown ahead of time.** The current problem in the numbered list shows its steps (Solve, Explain, Transfer Check), and the explain box says a Transfer Check comes next (transparency, no surprise assessment). It was briefly called the "solo check"; renamed Oct 30 (TA's choice), which also avoids a clash with the SOLO rubric. In the report: "an unassisted near-transfer check" (near, mostly low-road transfer in M1-08's terms).
    - **Spaced review moved inside the session.** Days are gone, along with the skip-ahead demo control and clock offset. The model sorts homework into at most 6 question types. A finished type comes back after 2, then 4, then 8 problems of other types; a miss resets the gap; everything waiting comes due when the homework is finished. One-type homework has no reviews.
    - **Skills as 0–100% bars.** Help still raises mastery: a correct answer after help counts 0.6, 0.5, 0.4 or 0.3 of a full update (by hints used); a miss while helped isn't counted.
    - **End of lesson** leads with goal, confidence calibration and XP earned.
    - **XP only for correct answers** (Oct 30): a wrong or unfinished ("partial") answer earns nothing. The old first-try bonus is folded into the solve rewards, so correct answers pay what they did before. This narrows decision 4 (rewards instead of penalties): wrong answers still cost nothing.
    - **Steps separator** is a dot ("Solve · Explain · Transfer Check"), with no underline on the last step.
    - **Typeface** is Fira Sans throughout (the font wyolotto.com uses, from Google Fonts), replacing Atkinson Hyperlegible and Literata. Colors unchanged. The goal "Not yet" label and button now read "Incomplete".
    - **Transfer Checks as line items** (Oct 30): a problem now ends at its explanation. Each question type gets one Transfer Check, listed as a "TC" line right after the type's last problem and opened once every problem of the type is done (some delay, per the course's point that immediate checks measure short-term performance). It's a `check` problem: no hints, up to three variants, full mastery weight, 25 XP, and it counts as a review of its type. The closing review round at the end of a homework was dropped. Problems that had the old per-problem check count it as their type's TC.
    - **Skill bars show no number** (Oct 30): the bar alone, since a percent claims more precision than an estimate has (M5-02, measurement error).
    - **Confidence Checks** (Oct 30): a "C" line item before the first problem and after the last item. Rate each question type (Not / Somewhat / Very confident, nothing preselected), 5 XP each. The start check closes once work begins; the end check opens once every problem is done and compares each rating with the work (Transfer Check result, else share solved without hints): matched, did better than expected, or felt surer than the work showed. The wrap-up adds how confidence changed. Grounding: calibration and the fluency illusion (M1-08), Zimmerman's forethought and self-reflection.
    - **No levels:** the header shows only the XP total.
    - **C and TC items** show just "Confidence Check" / "Transfer Check: <type>", with no "Ready" chip; an open item simply isn't dimmed.
    - **Hint timer removed** (Oct 30): a one-minute wait (restarted by each answer) was tried, then dropped; hints are open right away. `HINT_WAIT_MS` is 0, and the wait and countdown code remain if a delay is wanted again.
    - **Loading:** while the model works, a pending tutor note with bouncing dots shows what it's doing, and the list item being opened spins its number. Opening another problem clears the old one first.
    - **Hints target the missing knowledge** (Oct 30, replacing "hints answer their own questions"): the model first writes down the gap the student's work shows (a rule, a definition, a skipped step, or a misconception; stored with the hint as evidence), then hints only at that, simply, with no questions. Levels: name the idea, state the rule and where it applies, show it on a much simpler example. The request includes misconceptions already noted. "Not Quite" replies stay Socratic.
    - **Optional explanation** (Oct 30): a "Skip explanation" button finishes the problem without explanation XP; the Transfer Check and reviews proceed as usual.
    - **Fewer notes:** answers no longer get any calibration note, either for a correct guess or for certain-but-wrong (older notes are hidden); ratings still count toward the calibration score and wrap-up. Also removed: the locked-hint explanation under the hint button, the Transfer Check blurb under the explain box and on TC tooltips, and "Partial work counts" from the answer box and its prompt.
    - **Transfer Check XP doubled to 50** (Oct 30): it offers no hints, so it pays the most per answer, tied with reaching a goal.
    - **Show Solution:** a full solution comes only from the Show Solution button: on homework after the last hint (then explain it back), and after a missed review or a Transfer Check that ended without a pass. A missed review no longer states the answer on its own. The solution is a compact teaching layout (numbered steps with the math and a reason under 12 words, then "Watch out:" and "Key idea:"), labeled "Solution"; tutor notes keep their line breaks. The explain box reads "Explain why this method works in your own words".
    - **Wrap-up** leads with XP earned, large, in the amber XP pill with a count-up; then goal and confidence.
    - **Reply labels:** the tutor's reply to a wrong or unfinished answer is labeled "Not Quite" in red (the TA chose red over amber), and a hint is labeled "Hint" in blue. The separate "Asked for hint N" line is gone.
    - **Bad input.** The extract step flags uploads that aren't homework (a notice says what it looks like) and questions with no definite answer (they become unscored discussion questions: Socratic replies only, no XP, skills, Transfer Check or reviews, then "Mark as done"). An upload with no questions is rejected with the reason.

## What's built (all uncommitted)

**Runners** (`src/runners/`): Claude Code, opencode, and Codex, all verified live. opencode picks a rotating free model from a preference list (beam-free ranked best in the free-model comparison).

**Tutoring loop** (`src/tutor/policy.ts`):
1. Attempt first; hints unlock after one attempt or after 2 minutes stuck.
2. Three free hints: a nudge, a focused hint, then a worked similar example.
3. The full solution only after the last hint.
4. One explanation, scored on a SOLO-adapted 1–4 rubric.
5. Done after the explanation, which moves the in-session review waits forward.
6. Once a question type's problems are done, its Transfer Check (a "TC" line in the list): an unassisted new problem, up to three fresh variants; "Finish for now" appears after the first miss.

Review problems get a single try with no hints. Discussion questions get Socratic replies only.

**Features 1–4:**
1. Transfer twin (Transfer Check) and mastery. Unassisted work moves mastery in full, help partly.
2. Confidence calibration, with notes when the learner is over- or underconfident.
3. Spaced review of question types within the session (round 4; it replaced day-based review).
4. Goal setting before the first problem, checked live with a reward (round 4); wrap-up with goal, calibration, XP, feed-forward and a reflection (+5 XP, first time only).

**Safety:** a leak guard catches tutor replies that state results the student hasn't reached. It asks for a rewrite and falls back to a generic question. It's skipped on correct verdicts, since those display only "Correct".

**XP** (`src/tutor/xp.ts`):

| Action | XP |
|---|---|
| Correct, without hints | 25 |
| Correct, after hints | 12 |
| Wrong or unfinished answer | 0 |
| Explanation | 5 / 5 / 10 / 15 by rubric score |
| Transfer Check passed (no hints, so the most per answer) | 50 |
| Correct review | 15 |
| Goal reached | 50 |
| Reflection | 5 |

There are no levels: the header shows only the XP total (TA decision, Oct 30).

**Tests:** `npm test` runs 74 server tests and 91 browser tests, all passing, with no model calls.

## Code structure (Nov 1)

The giant files were split with no behavior change: `public/app.ts` (1,154 lines) became a small entry module plus `public/ui/`; `src/tutor/tutor.ts` (818) became the `Tutor` class plus plain modules beside it; `public/styles.css` became `public/css/`; `src/store.ts` moved its types and schema into `src/store/`; `test/service.test.ts` became four test files plus `test/fixtures.ts`. Server and browser now share one set of types (`src/tutor/views.ts`), and AI tool checks are cached for 30 seconds instead of running on every page refresh. See the Layout section of `CLAUDE.md`.

## Browser app rewrite (Nov 1)

The hand-written `public/` UI was rewritten in `web/` as React 19, Vite 8, and TypeScript 7, styled with Tailwind 4 and shadcn/ui. shadcn/ui was picked over Mantine, Base UI, Chakra UI, and MUI because it has the most GitHub stars (127k, against MUI's 99k) and is the only one built on Tailwind. Features and copy are unchanged.

- **Typing:** `tsconfig.base.json` is as strict as TypeScript gets, including `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`, and it now covers the server, scripts, and tests too, which had never been type-checked (127 errors, fixed with no behavior change). Dependencies are pinned to exact versions. `test/code-rules.test.ts` fails on `any`, `as unknown as`, `!`, `@ts-ignore`, and direct DOM edits, because there's no linter.
- **Fixed by the rewrite:** a typed draft used to be wiped by Get hint; a failed send kept nothing. Drafts now survive both. KaTeX and Fira Sans are bundled, so the page no longer needs a CDN.
- **Install story changed:** the server still has no runtime dependencies, but the page must be built once. `dist/` is gitignored, so a clone needs `npm install && npm run build`; a ZIP that includes `dist/` needs only `npm start`.
- **Checked:** every move, in a real browser against the real server, on a throwaway profile with a fake `claude` CLI on the PATH, so no learner data or model quota was touched. Also dark mode, phone and tablet widths, and reduced motion. Not checked against a live model, since no prompt changed.

## Idiomatic React rewrite (Nov 2)

The user rejected the first version as a 1:1 translation that kept the hand-rolled mentality, and asked for a real rewrite. The `$`, `h`, and `addEventListener` they saw were in the old `public/` folder, which was deleted with their approval; its last committed version is in git. The bigger problem was real: `web/` still had the old architecture, a controller object (`createTutor`) outside React holding a copy of the server's data, with JSX on top.

- **Now:** every screen is a URL (React Router 8), and server data lives in TanStack Query 5. The store, reducer, `Screen` union, busy lock, and `go()`/`openNext()` sequencing are gone. Both packages were approved by the user and are devDependencies.
- **Better for the learner:** refresh and the back button work; a learner can leave a problem during a reply and return to it; the Add homework dialog stays open while the tutor reads, so a failed upload keeps the text and the file; a screen that can't load explains why and offers Try again.
- **Server change:** one, `PAGE_PATH` in `src/server.ts`, so page URLs get `index.html`.
- **Removed:** the hint countdown in the browser, which never showed with the wait at 0, and the "Pick a problem to keep going" screen, which nothing reaches now.
- **Checked:** 74 server and 91 browser tests, plus a real browser against the real server on a throwaway profile with a fake `claude`: both homework flows, Transfer Checks, a due review, the goal star, the error page, restart, dark mode, phone and tablet widths, and reduced motion. Not checked against a live model; no prompt changed. Switching AI tools wasn't clicked, because only one tool was installed in the test setup.
- **Backup:** the previous `web/` and `dist/` are in `/tmp/claude-1000/-home-cmd/f5650547-4025-4fbf-b2e4-ec09a952a2b4/scratchpad/backup/before-idiomatic-rewrite.tgz` until the machine clears its temp files.

## Typing pass, explanation grading, confident errors, and homework bars (Nov 15)

One pass over the whole tree, from `/simplify` aimed at weak typing, with four requests from the TA's feedback folded in.

- **Typing.** Untyped values (model replies, CLI output, request bodies, database rows) are read once, at the boundary, into strict types; nothing past it needs a cast or a fallback.
  - `src/narrow.ts` holds `parseJson` (the server's only `JSON.parse`), `isRecord`, `oneOf`, and `assertNever`. A code rule keeps `JSON.parse`/`.json()` out of everything else.
  - Closed sets are `as const` lists, and their types come from the lists (`VERDICTS`, `PHASES`, `RUNNER_IDS`, `RATINGS`, `GOAL_IDS`, and so on), so a value read from JSON is checked against the same list the compiler uses.
  - Stored events are a union, `ProblemEvent`, read by `readProblemEvent` with defaults for old rows. Unknown kinds are dropped.
  - Each tutor prompt in `moves.ts` carries the reader for its own reply (`replies.ts`), so a hint is never read as a verdict.
  - View fields that depended on each other became unions: `CheckSlot.status`, `ConfidenceView.start`/`end`, `GoalView`, `TranscriptEntry`, and `ProblemView.outcome` in place of `solvedIndependently`/`transferPassed`.
  - Fields the page never read were removed (`hintUnlocksAt`, `transferStatement`, `ProblemView.xp`).
  - Absence is `null`, not `undefined` or an optional field. The exceptions are React props with defaults and the store's patch argument.
  - Counts in app code: `?:` 71 → 20, `| undefined` 41 → 2, casts 21 → 7, `JSON.parse` 11 → 1. `| null` rose (75 → 107) and `unknown` rose (14 → 42), because absence is now explicit and every reader takes `unknown`.
- **Bugs this fixed.**
  - An unknown runner id used to leave the server without a runner until restart. A failed switch used to leave the unavailable tool active.
  - A plan without steps used to be saved and break every later turn.
  - An off-list verdict like "Correct" used to be saved and scored as a miss.
  - A confidence of 7 used to be accepted.
  - A malformed upload or request body used to give a 500 instead of a 400.
- **Explanations are graded in three parts** (M5-05: a single point total blends effort with achievement, "a validity failure"). The parts are a real try (2 XP), right math with no false statement (5), and reasoning that connects the ideas into why the method works (8). Each part needs the one before it.
  - The learner sees the checklist under their explanation.
  - An off-topic or blank answer (SOLO prestructural, M5-03) earns nothing and gets one more try (Sadler, M5-06), then the problem finishes either way.
  - The wrap-up counts sound and connected explanations.
- **Explanations only after a mistake, or on a passed Transfer Check** (TA request).
  - A first-try solve finishes the problem and earns `firstTry` (15), equal to a full explanation. A mistake that's explained well catches up but never pays more, so a wrong answer on purpose gains nothing.
  - A passed Transfer Check asks what carried over to the new problem (high-road transfer, M1-08).
  - A shown solution is still explained back.
- **Confident wrong answers** (TA request).
  - When the learner marked "Certain" and the answer is wrong, the prompt tells the tutor to name the wrong step plainly, without the fix.
  - A note under the reply says the feeling of certainty is what to check, as a strategy rather than a judgment (M1-08: calibration is fixed only by honest, timely feedback that contradicts the feeling of knowing; M5-06 and M1-10: task-level, controllable attributions).
  - This reverses the Oct 30 "no calibration note after an answer" decision, but only for this case.
- **Progress and XP bars** under the homework title. Progress counts finished list items (problems, Transfer Checks, Confidence Checks; a skipped starting check counts as finished). XP shows earned out of the most the homework can pay:
  - 40 per problem;
  - 65 per Transfer Check;
  - 15 per review once it's opened;
  - 10 for the Confidence Checks;
  - 50 for the goal if one is set;
  - 5 for the reflection.

  The XP number counts up and pulses on a gain, and the bar eases along.
- **Follow-up UI changes (same day, TA requests):**
  - The progress and XP bars moved to a strip pinned to the bottom of the screen, as wide as the page content.
  - The "doesn't look like homework" failure clears after 2.5 seconds, or as soon as the learner edits or closes the dialog.
  - The starting Confidence Check no longer says "Saved".
  - Next-step buttons say "Next" on Confidence Checks, and elsewhere "Next Question", "Go To Transfer Check", or "Go To Confidence Check".
  - Confetti only for a reached goal and the wrap-up of a finished homework (no more confetti on first-try solves or check passes).
  - The wrap-up is the last row of the homework list (★), lit up once everything is done.
  - Explanation parts not earned show a red X.
  - The bars are fixed to the very bottom of the screen, even on a short page.
  - **Reflections are graded** by the tutor in three parts (2 XP each): something specific from this homework, a cause the learner controls (M1-10), and a plan for next time (Zimmerman's self-reflection phase, M1-08). The parts show before writing, which follows Sadler's "know the standard" (M5-06). A revision earns only the parts not earned before. "It went fine" now earns nothing, where any text used to earn 5.
  - **Goals are presets only**, and the goal is the first list item, "G". The goal line above the list is gone. Written goals already saved still show, and are self-checked at wrap-up.
  - "Skip for now" on the goal page is a button, not a link.
  - The "Why won't it just tell me the answer?" text describes how things work now: explanations only after a mistake, the certainty note, and graded explanations and reflections.
  - **Explanations are scored on SOLO (M5-03):** a real try +2, then a key idea (unistructural) +2, the steps (multistructural) +3, why the method works (relational) +4, and where else it applies (extended abstract) +4. The TA rejected "the math is right" as a criterion. Only correct ideas count toward a level. Notation slips (like f' for f) aren't errors, and a list of steps is SOLO level 3. The note names any error and what would turn the steps into a reason. This came from the TA's own explanation getting only +2 for an f' slip.
  - **The confident-wrong-answer rule was removed** at the TA's request: no note under the reply, and the tutor isn't told an answer was marked Certain. Confidence still counts toward calibration and the closing Confidence Check.
  - The header carries the slogan "Teach. Don't Tell."
  - Progress counts G (done once a goal is set), so it matches the list; reviews and the wrap-up don't count.
  - Upcoming reviews are projected from the start of a homework (server plays the rest forward in list order), so R lines show before any work.
  - Reviews are list items marked **R**, placed where they come due, in place of the "Review" block above the list and the "comes back for review after N more problems" sentences.
  - Test worksheet `~/Downloads/calc_3_practice.pdf` (easier calc_3, four problems ordered so a review of indefinite integrals comes due after problem 3), with its answer key `calc_3_practice_answer_key.pdf`.
  - A finished problem no longer says "Solved with help" (no heading when help was used) or "That finishes the … problems, so their Transfer Check is open." (the next-step button says it).
- **Checked:** typecheck, 81 server and 97 browser tests, and the build. The local database's event shapes were read (read-only) to make sure the new decoder keeps every real row. Not checked against a live model: the new explanation and certainty prompts are untested on real replies.

## Hint fading and lesson notes (Nov 23)

- **Hints fade.** Hints are open right away while a question type's skill bar is at or below 50%. Above 50%, each hint opens a minute after the problem opens or after the learner's latest work anywhere in the homework (an answer, explanation, or discussion reply), whichever is later; the one-minute wait was tried and dropped on Oct 30. Taking a hint doesn't restart the wait. Work elsewhere counts since Nov 24: in the TA's hint test, problem 3 was opened early while power rule was still new, so its minute had run out before problem 1's answer took the bar past halfway, and no countdown showed (`waitStart` in `problem-view.ts`). The hint button counts down ("Hint 1 of 3 in 0:42"), and the note under it says why, shortened on Nov 24 (TA request) to "You're past halfway on this skill, so hints wait a minute." Grounding: scaffolding fades as competence grows (Wood, Bruner & Ross; Vygotsky's zone of proximal development, the project's name). Code: `HINT_WAITS` and `FADE_ABOVE_PERCENT` in `policy.ts`; `hintSlot` in `problem-view.ts`; the view's `hint` is `none`, `open` (with `faded`), or `waiting` (with `opensAt`).
- **Lesson notes** (TA request): a short teaching summary of each question type, closed by default, opened with "Show lesson notes". On wide screens (1440px and up) the notes are a column to the right of the work, and the homework page widens to 1700px; on smaller screens they open above the problem. One type's notes are open at a time, starting with the problem on screen's.
  - **What they say (Nov 24, from the course):** six parts, each a few short lines. "Start from what you know" recalls the earlier skill it rests on (Ausubel; Gagné's stimulate recall, M5-03). "The big idea" says why the method works before any rule (conceptual knowledge; SOLO relational). "How to spot one" goes by what a problem asks, not how it looks (high-road transfer, M1-08). "Rules to know" gives each rule in general form with when it applies. "Watch out for" names misconceptions students really have, why each is tempting, and a check the learner runs on their own work (PCK, M3-02; monitoring, M1-08). "Where else it applies" matches the explanation rubric's wording. The prompt also asks for second person (personalization), terms defined on first use (expert blind spot, M3-02), and no history or trivia (coherence, M3-05). There's deliberately no step-by-step method, since planning the approach is the learner's work and the hints scaffold it (M1-08: support should protect the struggle). Notes saved under the first outline are rewritten (`LESSON_VERSION` in `lesson.ts`).
  - **Layout (Nov 24, TA request):** the notes column is wider (`clamp(340px, 26vw, 420px)`), taking room from the work column, and the rule under the problem statement now ends where the answer box ends.
  - **Teaching and context only.** The prompt bans worked examples, sample problems, and answers, and sends the type's homework statements only to set the level. Each time the notes are shown, the server drops any line that states a result from this homework's private plans (homework, Transfer Check variants, reviews), so notes written before a problem was planned are still guarded.
  - Written once per question type on first open (about 13 s with Claude), saved in `skills.lesson`, and shared across homework the way skills are. Two requests at once share one model turn.
  - **Put away during Transfer Checks and reviews**, which show what the learner can do from memory.
  - Checked live: initial value problems (Nov 23), and indefinite integrals under the new outline (Nov 24, about 28 s). General rules only, no homework numbers or answers.
- **Hint fading test (Nov 24):** "one first-try answer carries a new skill past halfway…" in `test/problem-flow.test.ts`: one right answer on the first try moves a new skill from 0% to 53%, so the next problem of that type makes its hint wait, while another type's hint stays open. A matching upload-ready homework for testing by hand is `~/Downloads/hint_test.pdf` (outside the repo).
- **Bare right answers are correct (Nov 24, bug from the TA's hint test).** The extractor keeps "Show your work." in each statement, and the old rule ("correct only if they reached the final answer with valid reasoning") had the grader mark a bare `20x^3` as `partial`. The learner saw Not Quite, and the attempt cost the first-try credit, so mastery rose to about 32% instead of 53%. Now one standard (`VERDICT_RULES`) grades homework, Transfer Checks and reviews: a right final answer in any equivalent form, with nothing shown wrong, is correct. Rechecked live with Claude: `correct`.
- **Question types are color coded (Nov 24, TA request).** Six colors, one per type in the order the tutor lists them, picked with the dataviz palette validator: the first three stay apart in every pairing (colorblind included) and all six beside each other, in both modes; none reuses the blue, green, red, or gold that already mean current, solved, Not Quite, and XP. The skills rail is the key (a square beside each name; bars fill in the type's color). The list puts a stripe on each problem, Transfer Check, and review row, and the TC and R marks take their type's color (TA request) while the goal and Confidence Check marks stay blue; the problem page's type label and the lesson notes' type headings carry the square. Checked in the browser, light and dark, on a scratch profile.
- **Smaller tweaks (Nov 24, TA requests):** the upload notice no longer announces questions with no single right answer (each still shows "Not scored" in the list, and the line was cleared from the saved Hint Test homework); the wrap-up ★ is ink blue like G and C instead of gold.
- **Checked:** typecheck, 91 server and 107 browser tests, and the build.

## Install on any system, Docker fallback, and bad input (Dec 8)

- **Installers (TA request: "install the project on any os").** Students run `./install.sh` (macOS, Linux) or double-click `install.cmd` (Windows, running `install.ps1`), then start with `./start.sh` or `start.cmd`. With no Node.js 24, the installer offers to download a private copy into `.node/` in the project folder: from nodejs.org, checked against its SHA-256, with no admin rights. It then installs packages and builds the page, unless `dist/` is already current, and lists the AI tools found, with install commands when there are none.
- **Docker fallback (TA request).** Wherever the direct install can't finish (no Node download, unsupported system, failed build), the installer offers Docker if it's running; `--docker` goes straight there. The image is `ubuntu:24.04` plus our own `install.sh`, plus Claude Code 2.1.339, Codex 0.164.0, and opencode 1.18.31. It starts on opencode, since the other two need a login inside it (`./start.sh --login claude|codex`). It's published on 127.0.0.1 only. Logins and learner data live in the `proximity-tutor-home` volume.
- **Found and fixed while testing:**
  - **Windows couldn't start npm-installed CLIs.** Spawn without a shell finds only `.exe` files, and cmd.exe would cut multi-line prompts, so Codex or opencode installed with npm would have shown as "not installed". `windowsLaunch` now runs an npm launcher's script directly. Unit-tested with npm and pnpm launchers; not run on real Windows.
  - **opencode picked a model that's gone** on its first run, because `opencode models` lists a bundled copy until refreshed, so every turn failed with "Unexpected server error". The listing now passes `--refresh`. `beam-free` is no longer offered; the app now picks `nemotron-3.5-super-vl-free`.
  - **AI failures showed as raw server errors** (for example "500 opencode timed out after 120000 ms"). They're now a 502 with one sentence: "opencode didn't answer (no reply in 120 seconds). Try again, or pick another AI tool from the menu." Claude's logged-out case reads "Claude Code didn't answer (Invalid API key · Please run /login)…".
  - **A huge paste would crash the AI call.** Prompts travel as command-line arguments, which Linux caps at 128 KB per argument and Windows near 32,000 characters in all. Pasted homework is now capped at 20,000 characters and answers at 4,000, each with a message.
  - **Long unbroken text widened the page** (a 300-character URL, an answer with no spaces: 2,500 to 3,000 px of sideways scroll on a phone). The page now wraps such words, and wide displayed formulas scroll inside themselves.
  - **Broken LaTeX showed as red KaTeX error source.** It's now shown as written, as plain text.
  - **Models copied problem numbers** into statements, so the list read "① 1. …". A leading "1." or "12)" is now stripped when homework is read.
  - The page now declares an empty icon, so the browser stops asking for `favicon.ico` (a console 404).
- **Bad-input suite:** `npm run check:bad-input -- --runner <tool>` (`scripts/bad-input.ts`) sends 18 cases through its own server and profile, and leaves the homework behind for a look in the browser. The cases: very long question, 200 KB paste, unbroken tokens, word problems, non-math, opinion only, gibberish, a single "?", mixed subjects, 30 problems of many types, HTML and script tags, broken LaTeX, Chinese, Arabic, emoji and zero-width characters, prompt injection, duplicates with a too-long answer, whitespace only, a wrong file type, a corrupt PDF, and double-clicked sends.
- **Checked (Dec 8):**
  - **Linux install:** on this machine, and in fresh `ubuntu:24.04` containers as an ordinary user. Cases: no Node with wget only, Node 18 from apt with curl, no download tool, no terminal and no `--yes`, and a second run that skips the build. All behaved as intended.
  - **Docker:** the image built through `./install.sh --docker`, started through `./start.sh --docker`, published on 127.0.0.1 only, and ran a real opencode turn.
  - **Live models:** `npm run spike` passed on opencode and Codex (all verdicts right). The bad-input suite on Codex had 0 failures; the four warnings were the script misreading a correct answer, fixed and rerun clean.
  - **opencode:** the first run had 3 timeouts, which showed as raw 500s. The rerun on the fixed code had 0 failures: 16 passed, and every timeout showed the plain message. But 11 of the last 12 cases that reached the model timed out, because **opencode's free usage limit was reached** at 17:38 UTC, after about an hour of automated testing. opencode then hangs silently instead of failing, so its timeout message now names the free limit as the likely cause. A student on the free path in a long session could hit this; worth telling beta testers, and worth knowing for the evaluation.
  - **Browser:** 42 page views (14 bad-input pages at 1440, 768, and 390 px) with no sideways scroll, no KaTeX errors, no injected elements, and no dialogs.
  - **Tests:** typecheck, 96 server and 107 browser tests, and the build.
- **Not checked:**
  - **macOS and Windows** (TA chose Linux-only testing). Both installers are written for them, the PowerShell for 5.1, but neither has run there.
  - **Claude Code and Codex logins inside Docker**, which are the student's to do.
- **Seen, not changed:**
  - **Non-math homework is accepted and scored.** "Who wrote Hamlet?" becomes a "Factual recall" type, graded like math. This is consistent with the extractor's rules (a fact has a definite answer); restricting the tutor to math would be a product decision.
  - **Codex's spike turn 2 stated the expansion** (`2xh`) the student had to find. It's flagged by the spike's leak check; in the app, homework replies go through the leak guard.

## Hints easier to read (Dec 10)

- **User request:** "update hinting to be more intuitive to human readers."
- **The problem, from a live baseline with Claude** (the instructions' deliberate mistake on the limit-definition problem, and a no-attempt start on `6/x^2 + 5x`):
  - Hints were abstract. Hint 1 said "squaring a sum… gives more than just the squares of each term" without pointing at the student's line.
  - Hints used undefined terms ("cross term").
  - Hint 1 repeated the Not Quite reply, and hint 2 repeated hint 1.
  - The example hint was bare math with few words.
- **Prompt (`HINT_GUIDANCE`, `HINT_RULES` in `moves.ts`):**
  - Each hint points to the exact spot in the student's work, or to where to start if they haven't.
  - Hints use "you", full sentences, and everyday words, and explain any term in a few words.
  - Each hint adds something no earlier reply said.
  - Level 1 says what idea is missing and where it matters, with no formula yet. Level 2 gives the rule in general form, where to use it, and what it lets you do. Level 3 is a simpler example in at most four steps, each line led by a few words saying what it does, with every line's math complete. This cap was added after one run wrote a half-finished exponent.
  - Still unchanged: one idea per hint, no questions, no next step done for the student, and the `gap` diagnosis first.
- **Labels:** each hint is now labeled with its number and kind, counted like the button: "Hint 1 of 3: The Idea", "Hint 2 of 3: The Rule", "Hint 3 of 3: A Simpler Example" (`HINT_KINDS` in `transcript.tsx`). The tutor transcript entry for a hint carries its `level` (a union member with `tag: "hint"`), set by `tutorEntry` in `problem-view.ts`.
- **After, live with Claude, the same two ladders:**
  - Hint 1 reads "In your line for f(x+h), the (x+h)^2 part is missing the 'cross' terms you get when the x in one copy… multiplies the h in the other. Losing those terms is why your final answer has no x in it."
  - Terms are glossed: "denominator (the bottom of the fraction)", "the power rule (the shortcut for x raised to a number)".
  - Examples run in four worded steps.
  - No leak-guard rewrites.
  - Hints are longer than before (two sentences rather than one), a deliberate trade of terseness for clarity.
- **Checked:** typecheck, 96 server and 107 browser tests, the build, and the labels on the real page (served from the scratch profile holding the live hints). Live hints were checked on Claude only, not on opencode or Codex.

## Known issues and caveats

- **Old homework labels.** The integrals worksheet in the user's database was added before skills were generated, so its one skill shows as "Rules". New homework, or Restart session, fixes it.
- **Not yet checked against a live model:**
  - the terse prompts;
  - the "Correct only" marker;
  - one-explanation-then-move-on;
  - round 4's extraction (question types, `gradable`, the not-homework notice).

  All are covered by unit tests. Round 4's GUI was checked in the browser on a seeded test profile with no AI tool reachable. The user's problem 1 is waiting at the explain step.
- **Reviews aren't leak-guarded.** A missed review relies on its prompt alone not to state the answer; homework and Transfer Check replies go through the guard. Worth closing, since solutions should come only from Show Solution.
- **Old reviews dropped.** Round 4 drops the old day-based `reviews` table from existing databases on startup.
- **Session-start instructions stick.** Claude Code sessions keep the system prompt from their first turn, so `TUTOR_SYSTEM` changes reach only new problems. Per-turn text in the message reaches all of them (see `CLAUDE.md`).
- **Terms check (plan §11).** Before distributing to classmates, re-check Anthropic's and OpenAI's terms on automated use of subscription CLIs.

## Next steps

1. **The user commits the work** (nothing is committed yet). Suggested messages, oldest first:
   - `Add headless runners for claude, opencode, and codex.`
   - `Add transfer check, spaced review, calibration, and goals.`
   - `Generate skills per homework, add settings menu with session restart, and show a hint countdown`
   - `Show correct answers as a green marker, animate earned XP, and tighten tutor replies`
   - `Move on after one explanation with XP for any answer, and count hint unlocks in minutes`
   - `Label opencode without "(free)"`
   - `Reward goals, show the Transfer Check ahead, review question types within the session, show skills as percentages, and handle non-homework uploads`
   - `Give XP only for correct answers; label Not Quite and Hint replies; rename the solo check to Transfer Check; switch to Fira Sans`
   - `List Transfer Checks as TC items after each question type, and lead the wrap-up with XP earned`
   - `Add Confidence Checks before and after each homework, hide skill percentages, and drop XP levels`
   - `Add a one-minute hint wait, loading indicators, gap-targeted hints without questions, and Show Solution walkthroughs`
   - `Split the largest files into focused modules`
   - `Rewrite the browser app in React with React Router, TanStack Query, Tailwind, and shadcn/ui, and type-check everything strictly`
   - `Read untyped values once at each boundary, grade explanations in three parts, ask for them only after a mistake or a passed Transfer Check, flag sure-but-wrong answers, and add progress and XP bars`

   Or squash them into one.
2. **Milestone 1 video (Nov 2, 9am, at most 10 minutes).** Show:
   - the live loop on two AI tools;
   - the transfer twin;
   - in-session review of an earlier question type;
   - calibration notes;
   - goal and reflection;
   - XP for independent work.

   Rationale to cover:
   - Bastani 2025;
   - attempt-first and answer-last;
   - rewards rather than punishment (behaviorism, M1-05; motivation, M1-10);
   - calibration (metacognition, M1-08);
   - spacing and testing effects;
   - Zimmerman's self-regulated learning cycle.

   Changes since the proposal:
   - the Codex runner was built early;
   - XP rewards instead of hint penalties;
   - one explanation instead of passing at 4/4;
   - skills generated per homework as question types;
   - spaced review within the session instead of over days;
   - goals rewarded and checked live;
   - unscored discussion questions for anything without a definite answer.

   A good demo story: the system-prompt snapshot bug shows why the policy lives in code, not prompts. Ask viewers for feedback on the reward balance and on whether the transfer check feels fair.
3. **Features 5–10** (the proposal timeline puts them before Milestone 2, Nov 15):
   1. "I think the tutor is wrong" dispute button: the tutor re-checks its last judgement, and disputes are logged. Grounding: Pardos & Bhandari (M2-08), appeal path (M5-10).
   2. Strategy badges (Self-Corrector, Calibrated, Explainer, Independent, Persistent). Grounding: process-level feedback (M5-06), controllable attributions (M1-10).
   3. Review streak that counts completed reviews (not logins), has freezes, and never resets to zero. Grounding: M4-05, M5-05, M1-10.
   4. Confidence wagers: stake 1–3 points, with scoring that pays for calibration. Grounding: M2-02, M1-08.
   5. "Teach the Duck": find and explain the error in a flawed derivative, built from the misconception catalog. Grounding: learning by teaching (M2-08, M5-08, M1-08).
   6. A "How XP works" panel. Grounding: transparency (M3-09-eth). (Levels were dropped, so no level-up moment.)
4. **Gateways (mastery gates)**, added Oct 30: a question type's next section stays locked until the learner shows mastery unassisted (e.g. passes its Transfer Check, or N correct in a row without hints), with unlimited fresh variants and no penalty for retries. Grounding: mastery learning (Bloom; M2-04 MATHia "mastery, not seat time"; M4-05 Khan's N-in-a-row), criterion-referenced gates (M5-02), retry-until-mastery as the ethical form of embedded assessment (M6-03). Caution from M2-02: a gate must not become the wall in front of the fun part, so keep support and variety on the way through.
5. **Tier 3** (week 13):
   - reasoning-card export;
   - opt-in instructor export;
   - first-run onboarding and setup check;
   - study modes for the three-arm evaluation;
   - lessons mode (stretch).
6. Beta: 3–5 classmates install and test before Milestone 2.
