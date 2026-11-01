# Project context and session log

Everything needed to pick this work up in a new session. `CLAUDE.md` holds the coding rules and verified CLI behavior; this file holds the why, the history, and what's next. Last updated 2026-10-30.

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

**Plan summary doc:** <https://claude.ai/code/artifact/72ede4f0-127f-4242-84be-c0cf4c024d59> (Claude Doc "Proximity Tutor — CS6460 Project Plan Summary"; project id `72ede4f0-127f-4242-84be-c0cf4c024d59`). It includes an architecture diagram and a timeline chart on the real dates.

**The app:** `~/dev/proximity-tutor/`.
- Git is initialized with **no commits yet**; everything is untracked.
- Learner data lives in `~/.proximity-tutor/tutor.db`; the AI tools run in `~/.proximity-tutor/workspace`.
- Run it with `npm start` (opens the browser) or `node --disable-warning=ExperimentalWarning src/server.ts` (no new tab). It serves <http://localhost:4747> on 127.0.0.1 only. Server-side changes need a restart; `public/` changes need only a page refresh.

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
1. Zero dependencies, using Node 24 type stripping.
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

**Tests:** `npm test` runs 68 tests, all passing, with no model calls.

## Known issues and caveats

- **Old homework labels.** The integrals worksheet in the user's database was added before skills were generated, so its one skill shows as "Rules". New homework, or Restart session, fixes it.
- **Not yet checked against a live model:**
  - the terse prompts;
  - the "Correct only" marker;
  - one-explanation-then-move-on;
  - the hint countdown on a fresh problem;
  - round 4's extraction (question types, `gradable`, the not-homework notice).

  All are covered by unit tests. Round 4's GUI was checked in the browser on a seeded test profile with no AI tool reachable. The user's problem 1 is waiting at the explain step.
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
