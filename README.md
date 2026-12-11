# Proximity Tutor

A local, gamified Socratic calculus tutor. It runs on the AI command-line tool a student already has (Claude Code, opencode, or Codex), so it needs no API key and no hosting. Named for Vygotsky's zone of proximal development.

## Install

Download or clone this folder, then run the installer from inside it:

- **macOS or Linux:** `./install.sh` in a terminal.
- **Windows:** double-click `install.cmd`.

The installer finds Node.js 24 or newer. If it's missing or too old, the installer offers to download a private copy into this folder, from nodejs.org and checked against its published checksum. That copy needs no admin rights and nothing else uses it. Then the installer installs the packages, builds the page, and lists the AI tools it found. The tutor needs one of these:

- [Claude Code](https://claude.com/claude-code), logged in;
- [opencode](https://opencode.ai), whose free models need no account;
- Codex, logged in.

Start the tutor with `./start.sh` (macOS, Linux) or by double-clicking `start.cmd` (Windows). It opens http://localhost:4747 in your browser.

### Docker, if the direct install can't run

Sometimes the direct install can't finish: an unsupported system, a declined Node.js download, or a failed build. If Docker is installed, the installer then offers to run the tutor in Docker instead. To go straight to Docker, run `./install.sh --docker` (Windows: `install.cmd -Docker`).

- **What's in the image:** Node.js and all three AI tools.
- **Starting it:** `start.sh` and `start.cmd` run the Docker image whenever the direct install isn't there. It's reachable only from this computer (127.0.0.1).
- **Logging in:** opencode's free models work right away, and the image starts on opencode. For Claude Code or Codex, log in inside it once with `./start.sh --login claude` or `./start.sh --login codex` (Windows: `start.cmd --login claude`).
- **Saved data:** logins and your work stay in the `proximity-tutor-home` Docker volume.

### With npm

With Node.js 24 on your PATH, run `npm install`, then `npm run build`, then `npm start`. A copy that already includes `dist/` needs only `npm start`, because the server has no dependencies and the page is already built.

## Use it

Add homework by pasting problems (up to 20,000 characters at a time) or uploading a PDF or photo. The tutor sorts it into question types, which become your skills. Set a goal for it, then work each problem:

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
npm run check:bad-input -- --runner opencode   # awkward homework and answers through the real server
```

The default Claude model is Opus; pass `--claude-model haiku` or `sonnet` for a faster, cheaper tutor.
