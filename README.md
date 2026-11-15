# Proximity Tutor

A local, gamified Socratic calculus tutor. It runs on the AI command-line tool a student already has (Claude Code, opencode, or Codex), so it needs no API key and no hosting. Named for Vygotsky's zone of proximal development.

## Run it

Requires Node.js 24 or newer and at least one of [Claude Code](https://claude.com/claude-code) (logged in), [opencode](https://opencode.ai), or Codex (logged in).

```sh
npm install      # first time only, from a clone
npm run build    # first time only, from a clone
npm start        # opens http://localhost:4747 in your browser
```

A copy that already includes `dist/` needs only `npm start`: the server has no dependencies, and the page is already built.

Add homework by pasting problems or uploading a PDF or photo. The tutor sorts it into question types, which become your skills. Set a goal for it, then work each problem:

1. **Try it.** Hints are there whenever you want one. Rate your confidence on each attempt if you like.
2. **Get free hints**, each aimed at what your work shows you're missing: the idea, then the rule, then a much simpler example. Hints never ask you questions. After the last hint, **Show Solution** walks you through the whole thing, step by step.
3. **Explain why it works**, once, in your own words, or skip it. Either finishes the problem. Every explanation earns XP, and connected reasoning earns more.
4. **Transfer Check (TC).** Each question type gets one, listed as a "TC" line right after its last problem and opened once that type is done: a new problem with no hints. It earns the most XP (50) and moves your skill the most. Miss it and you get another, up to three.
5. **Review within the session.** A finished question type comes back as a fresh problem after a few problems of other types, spaced further out each time you get it right. A Transfer Check counts as a review.
6. **Confidence Checks.** A "C" item at the very start and very end of each homework: rate how confident you feel about each kind of problem, then see at the end how your confidence compares with your work.
7. **Wrap up** with the XP you earned, your goal, how well your confidence matched your work, and a short reflection.

XP rewards correct answers (more when you solve without hints), explaining, solving new problems unassisted, reviewing, reaching your goal (the biggest reward), and reflecting. A wrong answer earns nothing but never costs anything. Hints never cost XP, and a problem solved with help still moves its skill forward a little. When your confidence doesn't match your work, the tutor points it out.

If an upload isn't really homework, the tutor says so and keeps any questions it asks. Questions with no single right answer, such as opinion questions, aren't scored, but the tutor still helps you think them through.

Learner data stays on your machine in `~/.proximity-tutor/` (override with `PROXIMITY_TUTOR_HOME`).

## Development

```sh
npm run dev                    # server plus Vite with hot reload
npm run typecheck              # strict type checks, server and browser
npm test                       # server and browser tests, no model calls
npm run spike                  # three-turn tutoring check on every installed CLI
npm run spike -- --runners claude --claude-model haiku
npm run compare:opencode       # rank the free OpenCode models on the same check
```

The default Claude model is Opus; pass `--claude-model haiku` or `sonnet` for a faster, cheaper tutor.
