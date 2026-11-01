// Browser side of Proximity Tutor: plain DOM, no framework. The server strips the types
// before sending this file, so it must stay one self-contained module.

interface RunnerStatus { id: string; label: string; ok: boolean; reason?: string }
interface AssignmentRef { id: string; title: string }
type Phase = "attempt" | "explain" | "transfer" | "discuss" | "done";
interface ProblemSummary { id: string; position: number; kind: "homework" | "discussion"; statement: string; skill: string; phase: Phase; solvedIndependently: boolean | null }
interface Skill { id: string; label: string; percent: number }
interface GoalView { text: string; kind: string; status: "met" | "not_met" | null; tracked: boolean; progress: string | null; xp: number }
interface ReviewQueue {
  due: { skill: string; label: string; inProgress: boolean }[];
  upcoming: { skill: string; label: string; after: number }[];
}
/** A Transfer Check line item, listed right after the last problem of its question type. */
interface CheckSlot { skill: string; label: string; afterPosition: number; problemId: string | null; phase: Phase | null; passed: boolean | null; available: boolean }
type Stage = "start" | "end";
interface ConfidenceResult { skill: string; label: string; start: number | null; end: number; evidenceText: string; call: "calibrated" | "overconfident" | "underconfident"; note: string }
/** The two Confidence Check line items, "C", before the first problem and after the last item. */
interface ConfidenceView { start: Record<string, number> | null; end: Record<string, number> | null; startOpen: boolean; endOpen: boolean; lastPosition: number; results: ConfidenceResult[] | null }
interface Assignment { id: string; title: string; notice: string | null; goal: GoalView | null; skills: Skill[]; reviews: ReviewQueue; checks: CheckSlot[]; confidence: ConfidenceView | null; problems: ProblemSummary[] }
interface TranscriptEntry { role: "learner" | "tutor" | "note" | "problem" | "correct"; text: string; xp?: number; tag?: "notQuite" | "hint" | "solution" }
interface ProblemView {
  id: string;
  kind: "homework" | "review" | "check" | "discussion";
  position: number;
  statement: string;
  skill: string;
  skillLabel: string;
  phase: Phase;
  hintLevel: number;
  maxHints: number;
  hintAvailable: boolean;
  hintUnlocksAt: string | null;
  revealAvailable: boolean;
  solvedIndependently: boolean | null;
  transferTries: number;
  maxTransferTries: number;
  transferPassed: boolean | null;
  skipTransferAvailable: boolean;
  transferStatement: string | null;
  transcript: TranscriptEntry[];
  xp: number;
}
interface Progress {
  xp: number;
  calibration: { calibrated: number; total: number };
}
interface AppState { runner: string; readsFiles: boolean; runners: RunnerStatus[]; assignments: AssignmentRef[]; progress: Progress; goals: { id: string; label: string }[] }
interface Summary {
  title: string;
  goal: GoalView | null;
  reflection: string | null;
  problems: number;
  finished: number;
  solvedIndependently: number;
  hintsUsed: number;
  checks: { passed: number; total: number };
  skillConfidence: { rose: number; matched: number; total: number } | null;
  reviews: { right: number; total: number };
  discussions: number;
  calibration: { calibrated: number; total: number };
  xp: number;
  next: string;
}

const HINTS_FREE = "Hints are free and don't affect your XP.";
const STEPS: [Phase, string][] = [["attempt", "Solve"], ["explain", "Explain"]];
const CONFIDENCE_LEVELS: [number, string][] = [[1, "Not confident"], [2, "Somewhat confident"], [3, "Very confident"]];
const BUSY_LABELS: Record<string, string> = {
  open: "Preparing This Problem",
  attempt: "Checking Your Work",
  transfer: "Checking Your Work",
  hint: "Writing a Hint",
  reveal: "Writing the Solution",
  explain: "Reading Your Explanation",
  discuss: "Reading Your Thinking",
  review: "Writing a Review Problem",
  check: "Writing Your Transfer Check",
  upload: "Reading Your Homework",
};

const app = {
  state: null as AppState | null,
  assignment: null as Assignment | null,
  view: null as ProblemView | null,
  summary: null as Summary | null,
  mode: "problem" as "problem" | "goal" | "summary" | "confidence",
  confidenceStage: "start" as Stage,
  busy: "" as string,
  /** The list item being opened while the tutor works, so its number can spin. */
  pendingKey: "",
  unlockTimer: 0,
  goalSkipped: new Set<string>(),
  confirmingRestart: false,
  /** The XP total the header shows, so gains can count up from it. */
  shownXp: null as number | null,
  xpFrame: 0,
  /** Each skill's last shown percent, so its bar grows from there. */
  skillPercents: new Map<string, number>(),
};

const $ = (id: string) => document.getElementById(id)!;
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

type Child = Node | string | null | undefined | false;

function h(tag: string, attrs: Record<string, unknown> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value as EventListener);
    else if (key === "class") el.className = String(value);
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  setChildren(el, ...children);
  return el;
}

/** Like replaceChildren, but skips empty slots, which replaceChildren would print as "null". */
function setChildren(el: HTMLElement, ...children: Child[]): void {
  el.replaceChildren(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? undefined : {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`);
  return data as T;
}

function renderMath(el: HTMLElement): void {
  const render = (window as unknown as { renderMathInElement?: (el: HTMLElement, opts: unknown) => void }).renderMathInElement;
  render?.(el, {
    delimiters: [
      { left: "\\[", right: "\\]", display: true },
      { left: "\\(", right: "\\)", display: false },
      { left: "$$", right: "$$", display: true },
    ],
    throwOnError: false,
  });
}

let toastTimer = 0;
function toast(message: string, ms = 4000): void {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove("show"), ms);
}

/** Tells screen readers about a change that's otherwise only animated. */
function announce(message: string): void {
  $("announce").textContent = message;
}

/** A countdown in whole minutes, rounded up: "2 min", then "1 min". */
function minutesLeft(ms: number): string {
  return `${Math.max(1, Math.ceil(ms / 60_000))} min`;
}

const problemsWord = (n: number) => (n === 1 ? "1 more problem" : `${n} more problems`);

/**
 * Runs one request at a time, showing what the tutor is doing meanwhile: a pending note in the
 * work area and, when opening something from the list, a spinner on that item.
 */
async function busy(kind: string, work: () => Promise<void>, pendingKey = ""): Promise<void> {
  if (app.busy) return;
  app.busy = kind;
  app.pendingKey = pendingKey;
  if (pendingKey) renderSidebar();
  renderMain();
  try {
    await work();
  } catch (err) {
    toast((err as Error).message);
  } finally {
    app.busy = "";
    app.pendingKey = "";
    if (pendingKey) renderSidebar();
    renderMain();
  }
}

const loading = (key: string) => Boolean(app.busy) && app.pendingKey === key;

// ---------- Data ----------

/** Reloads state and the open homework. Returns the goal if this refresh is the one that saw it reached. */
async function refresh(): Promise<GoalView | null> {
  const before = app.assignment;
  app.state = await api<AppState>("/api/state");
  if (app.assignment) app.assignment = await api<Assignment>(`/api/assignments/${app.assignment.id}`);
  renderHeader();
  renderSidebar();
  const goal = app.assignment?.goal;
  return goal?.status === "met" && before?.id === app.assignment?.id && before?.goal?.status !== "met" ? goal : null;
}

async function selectAssignment(id: string): Promise<void> {
  app.assignment = await api<Assignment>(`/api/assignments/${id}`);
  app.view = null;
  renderSidebar();
  // Forethought: a goal the learner sets themselves comes before the first problem.
  const scored = app.assignment.problems.some((p) => p.kind === "homework");
  if (scored && !app.assignment.goal && !app.goalSkipped.has(id)) {
    app.mode = "goal";
    renderMain();
    return;
  }
  await openNext();
}

type ListItem = { kind: "problem"; problem: ProblemSummary } | { kind: "check"; check: CheckSlot } | { kind: "confidence"; stage: Stage };

/**
 * The homework list in order: a Confidence Check first, each Transfer Check right after the last
 * problem of its type, and a closing Confidence Check last.
 */
function listItems(a: Assignment): ListItem[] {
  const items = a.problems.flatMap((p): ListItem[] => [
    { kind: "problem", problem: p },
    ...a.checks.filter((c) => c.afterPosition === p.position).map((c): ListItem => ({ kind: "check", check: c })),
  ]);
  return a.confidence ? [{ kind: "confidence", stage: "start" }, ...items, { kind: "confidence", stage: "end" }] : items;
}

/**
 * The next thing to work on: anything already in progress, then a due review, then the first
 * unfinished item in the list that's open. `skip` leaves out the item on screen.
 */
function nextStep(a: Assignment, skip?: string): { label: string; run: () => Promise<void> } | null {
  const reviewing = a.reviews.due.find((r) => r.inProgress);
  if (reviewing) return { label: `Review: ${reviewing.label}`, run: () => startReview(reviewing.skill) };
  const checking = a.checks.find((c) => c.phase === "transfer" && c.problemId !== skip);
  if (checking) return { label: `Transfer Check: ${checking.label}`, run: () => startCheck(checking.skill) };
  const started = a.problems.find((p) => (p.phase === "explain" || p.phase === "transfer") && p.id !== skip);
  if (started) return { label: "Back to your problem", run: () => openProblem(started.id) };
  const due = a.reviews.due[0];
  if (due) return { label: `Review: ${due.label}`, run: () => startReview(due.skill) };
  for (const item of listItems(a)) {
    if (item.kind === "confidence") {
      const stage = item.stage;
      if (stage === "start" ? a.confidence?.startOpen : a.confidence?.endOpen) return { label: "Confidence Check", run: () => openConfidence(stage) };
      continue;
    }
    if (item.kind === "check" && item.check.available && item.check.phase !== "done") {
      const c = item.check;
      return { label: `Transfer Check: ${c.label}`, run: () => startCheck(c.skill) };
    }
    if (item.kind === "problem" && item.problem.phase !== "done" && item.problem.id !== skip) {
      const p = item.problem;
      return { label: "Next problem", run: () => openProblem(p.id) };
    }
  }
  return null;
}

/** Picks up where the learner left off, or wraps up when everything is done. */
async function openNext(): Promise<void> {
  const a = app.assignment;
  if (!a) return;
  const next = nextStep(a);
  return next ? next.run() : showSummary();
}

/** The one next step offered when a problem, check, or review is finished. */
function nextAction(): { label: string; run: () => Promise<void> } {
  return nextStep(app.assignment!, app.view?.id) ?? { label: "Wrap up this homework", run: showSummary };
}

async function openProblem(id: string): Promise<void> {
  if (app.busy) return;
  app.mode = "problem";
  // Moving to another problem clears the old one, so the loading note isn't mistaken for it.
  if (app.view?.id !== id) app.view = null;
  await busy("open", async () => {
    app.view = await api<ProblemView>(`/api/problems/${id}/open`, {});
    renderSidebar();
  }, id);
  focusComposer();
}

async function openConfidence(stage: Stage): Promise<void> {
  Object.assign(app, { mode: "confidence", confidenceStage: stage, view: null });
  renderSidebar();
  renderMain();
}

async function startCheck(skill: string): Promise<void> {
  const a = app.assignment;
  if (!a || app.busy) return;
  app.mode = "problem";
  if (app.view?.id !== a.checks.find((c) => c.skill === skill)?.problemId) app.view = null;
  await busy("check", async () => {
    app.view = await api<ProblemView>(`/api/assignments/${a.id}/checks/${skill}/start`, {});
    await refresh();
  }, `check:${skill}`);
  focusComposer();
}

async function startReview(skill: string): Promise<void> {
  const a = app.assignment;
  if (!a || app.busy) return;
  app.mode = "problem";
  if (!(app.view?.kind === "review" && app.view.skill === skill && app.view.phase !== "done")) app.view = null;
  await busy("review", async () => {
    app.view = await api<ProblemView>(`/api/assignments/${a.id}/reviews/${skill}/start`, {});
    await refresh();
  }, `review:${skill}`);
  focusComposer();
}

type Move = "attempt" | "hint" | "reveal" | "explain" | "skip-explanation" | "transfer" | "skip-transfer" | "discuss" | "finish-discussion";

async function act(kind: Move, body: Record<string, unknown> = {}): Promise<void> {
  const before = app.view;
  if (!before) return;
  const corrects = (v: ProblemView) => v.transcript.filter((e) => e.role === "correct").length;
  let earned = 0;
  let correct = false;
  let bigWin = false;
  let goal: GoalView | null = null;
  await busy(kind, async () => {
    const view = await api<ProblemView>(`/api/problems/${before.id}/${kind}`, body);
    app.view = view;
    earned = view.xp - before.xp;
    correct = corrects(view) > corrects(before);
    bigWin = Boolean((view.solvedIndependently && before.solvedIndependently === null) || (view.transferPassed && before.transferPassed === null));
    goal = await refresh();
  });
  // These run after the re-render, so they land on the entries that were just added.
  if (correct) [...document.querySelectorAll(".transcript .correct")].at(-1)?.classList.add("fresh");
  const reached = goal as GoalView | null;
  const forWork = earned - (reached ? reached.xp : 0);
  if (forWork > 0) xpBurst(forWork, [...document.querySelectorAll(".transcript .xp-chip")].at(-1) ?? $("main"));
  if (reached) celebrateGoal(reached);
  else if (bigWin) celebrate();
  focusComposer();
}

async function showSummary(): Promise<void> {
  if (!app.assignment) return;
  app.mode = "summary";
  app.summary = await api<Summary>(`/api/assignments/${app.assignment.id}/summary`);
  renderMain();
}

// ---------- Header, settings, and sidebars ----------

function renderHeader(): void {
  const s = app.state;
  if (!s) return;
  countXp(app.shownXp ?? s.progress.xp, s.progress.xp);
  app.shownXp = s.progress.xp;

  const select = $("runner") as HTMLSelectElement;
  select.replaceChildren(...s.runners.map((r) =>
    h("option", { value: r.id, selected: r.id === s.runner, disabled: !r.ok }, r.ok ? r.label : `${r.label} (not installed)`)));
}

/** Just the running total: there are no levels (TA decision). */
function paintXp(xp: number): void {
  $("xp-text").replaceChildren(h("strong", {}, `${xp} XP`));
}

/** The header total counts up to a new value, so every gain is felt where the total lives. */
function countXp(from: number, to: number): void {
  cancelAnimationFrame(app.xpFrame);
  if (from >= to || reducedMotion()) return paintXp(to);
  const start = performance.now();
  const duration = Math.min(1600, 500 + (to - from) * 15);
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    paintXp(Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
    if (t < 1) app.xpFrame = requestAnimationFrame(step);
  };
  app.xpFrame = requestAnimationFrame(step);
}

function renderRestart(): void {
  const area = $("restart");
  const setConfirming = (value: boolean) => () => {
    app.confirmingRestart = value;
    renderRestart();
    area.querySelector<HTMLButtonElement>("button")?.focus();
  };
  if (!app.confirmingRestart) {
    setChildren(area, h("button", { class: "button danger", type: "button", onclick: setConfirming(true) }, "Restart session"));
    return;
  }
  setChildren(area,
    h("p", {}, "This clears all homework, XP, skills, and reviews. Your AI tool choice stays."),
    h("div", { class: "actions" },
      h("button", { class: "button danger primary", type: "button", onclick: restartSession }, "Restart session"),
      h("button", { class: "button", type: "button", onclick: setConfirming(false) }, "Cancel")));
}

async function restartSession(): Promise<void> {
  if (app.busy) return toast("Wait for the tutor to finish its reply, then restart.");
  try {
    await api("/api/reset", {});
  } catch (err) {
    return toast((err as Error).message);
  }
  Object.assign(app, { assignment: null, view: null, summary: null, mode: "problem", confirmingRestart: false, shownXp: null });
  app.goalSkipped.clear();
  app.skillPercents.clear();
  $("settings").hidePopover();
  await refresh();
  renderMain();
  toast("Session restarted.");
}

function renderSidebar(): void {
  const s = app.state;
  if (!s) return;
  // The explanation matters once there's homework to be tutored on.
  $("why").hidden = !app.assignment;
  renderHomework(s);
  renderSkills(s);
}

/** The skills come from the homework itself, so the rail stays hidden until some is added. */
function renderSkills(s: AppState): void {
  const skills = app.assignment?.skills ?? [];
  $("skills-rail").hidden = !skills.length;
  const current = app.mode === "problem" && app.view ? app.view.skill : undefined;
  $("skills").replaceChildren(...skills.map((skill) => {
    const was = app.skillPercents.get(skill.id) ?? skill.percent;
    app.skillPercents.set(skill.id, skill.percent);
    const fill = h("i", { class: skill.percent >= 100 ? "full" : "", style: `width:${was}%` });
    // Start from the old width so the bar visibly grows to the new one. No number is shown: the
    // bar is an estimate, and a percent would claim more precision than it has (M5-02).
    if (skill.percent !== was) requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = `${skill.percent}%`; }));
    return h("li", { "aria-current": skill.id === current ? "true" : false },
      h("div", { class: "skill-name" }, skill.label),
      h("div", { class: "meter", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": skill.percent, "aria-label": `${skill.label} mastery` }, fill));
  }));
  const c = s.progress.calibration;
  $("calibration").textContent = c.total
    ? `Your confidence matched your work ${c.calibrated} of ${c.total} times.`
    : "Rate your confidence on each attempt to see how well it matches your work.";
}

function renderHomework(s: AppState): void {
  const list = $("homework-list");
  const a = app.assignment;
  if (!a) {
    list.replaceChildren();
    return;
  }
  const picker = s.assignments.length > 1
    ? h("select", { "aria-label": "Homework", onchange: (e: Event) => selectAssignment((e.target as HTMLSelectElement).value) },
      ...s.assignments.map((x) => h("option", { value: x.id, selected: x.id === a.id }, x.title)))
    : null;
  const goal = a.goal
    ? a.goal.status === "met"
      ? h("p", { class: "goal met" }, h("strong", {}, "Goal reached: "), a.goal.text)
      : h("p", { class: "goal" }, `Goal: ${a.goal.text}`)
    : null;
  list.replaceChildren(h("section", { class: "homework" },
    picker,
    h("h3", {}, a.title),
    a.notice ? h("p", { class: "notice" }, a.notice) : null,
    goal,
    reviewBlock(a.reviews),
    h("ol", { class: "problem-list" }, ...listItems(a).map((item) =>
      item.kind === "problem" ? problemItem(item.problem) : item.kind === "check" ? checkItem(item.check) : confidenceItem(item.stage, a.confidence!))),
    h("button", { class: "link", type: "button", onclick: showSummary }, "Wrap up this homework")));
  list.querySelectorAll<HTMLElement>(".text").forEach(renderMath);
}

function problemItem(p: ProblemSummary): HTMLElement {
  const current = app.mode === "problem" && app.view?.id === p.id;
  const done = p.phase === "done";
  const label = `Problem ${p.position}${done ? ", done" : ""}${p.kind === "discussion" ? ", not scored" : ""}`;
  const showSteps = p.kind === "homework" && !done && (current || p.phase === "explain");
  return h("li", { class: [done ? "done" : "", p.kind === "discussion" ? "discussion" : "", loading(p.id) ? "loading" : ""].join(" ").trim() },
    h("button", { type: "button", "aria-current": current ? "true" : false, onclick: () => openProblem(p.id) },
      h("span", { class: "num", "aria-label": label }, String(p.position)),
      h("span", { class: "body" },
        h("span", { class: "text" }, p.statement),
        p.kind === "discussion" ? h("span", { class: "chip" }, "Not scored") : null)),
    showSteps ? steps(p.phase) : null);
}

/**
 * A Transfer Check as its own line in the list, marked "TC", so the learner sees it coming. It
 * opens once every problem of its type is done, so it tests the type after a little delay.
 */
function checkItem(c: CheckSlot): HTMLElement {
  const current = app.mode === "problem" && Boolean(c.problemId) && app.view?.id === c.problemId;
  const done = c.phase === "done";
  // An open check needs no label: it simply isn't dimmed.
  const status = done ? (c.passed ? "Passed" : "Finished") : c.phase === "transfer" ? "In progress" : c.available ? null : `Opens after problem ${c.afterPosition}`;
  return h("li", { class: ["check", done ? "done" : "", c.available || c.problemId ? "" : "locked", loading(`check:${c.skill}`) ? "loading" : ""].join(" ").trim() },
    h("button", {
      type: "button",
      "aria-current": current ? "true" : false,
      disabled: !c.problemId && (!c.available || done),
      onclick: () => startCheck(c.skill),
    },
      h("span", { class: "num", "aria-label": `Transfer Check on ${c.label}, ${(status ?? "ready").toLowerCase()}` }, "TC"),
      h("span", { class: "body" },
        h("span", { class: "text" }, `Transfer Check: ${c.label}`),
        status ? h("span", { class: "chip" }, status) : null)));
}

/** A Confidence Check as its own line, marked "C": a prediction before the work and a self-check after it. */
function confidenceItem(stage: Stage, c: ConfidenceView): HTMLElement {
  const done = Boolean(stage === "start" ? c.start : c.end);
  const open = stage === "start" ? c.startOpen : c.endOpen;
  const status = done ? "Done" : open ? null : stage === "start" ? "Skipped" : `Opens after problem ${c.lastPosition}`;
  const current = app.mode === "confidence" && app.confidenceStage === stage;
  return h("li", { class: ["conf-check", done ? "done" : "", done || open ? "" : "locked"].join(" ").trim() },
    h("button", { type: "button", "aria-current": current ? "true" : false, disabled: !done && !open, onclick: () => openConfidence(stage) },
      // Its place in the list (first or last) says which check it is; screen readers get it spelled out.
      h("span", { class: "num", "aria-label": `Confidence Check at the ${stage}, ${(status ?? "ready").toLowerCase()}` }, "C"),
      h("span", { class: "body" },
        h("span", { class: "text" }, "Confidence Check"),
        status ? h("span", { class: "chip" }, status) : null)));
}

function steps(phase: Phase): HTMLElement {
  const at = STEPS.findIndex(([p]) => p === phase);
  return h("ol", { class: "steps", "aria-label": "Steps for this problem" },
    ...STEPS.map(([, label], i) => h("li", {
      class: i < at ? "done" : i === at ? "now" : "",
      "aria-current": i === at ? "step" : false,
    }, label)));
}

/** The Transfer Check that follows this problem, if it's the last of its type. */
function checkAfter(v: ProblemView): CheckSlot | undefined {
  return app.assignment?.checks.find((c) => c.skill === v.skill && c.afterPosition === v.position && c.phase !== "done");
}

/** Question types that come back during the session, so spacing is visible rather than a surprise. */
function reviewBlock(q: ReviewQueue): HTMLElement | null {
  if (!q.due.length && !q.upcoming.length) return null;
  return h("section", { class: "reviews", "aria-label": "Reviews" },
    h("h4", {}, "Review"),
    q.due.length
      ? h("ul", { class: "review-list" }, ...q.due.map((r) => h("li", { class: loading(`review:${r.skill}`) ? "loading" : "" },
        h("button", { type: "button", onclick: () => startReview(r.skill) },
          h("span", { class: "text" }, r.label),
          h("span", { class: "meta" }, loading(`review:${r.skill}`) ? "Opening" : r.inProgress ? "In progress" : "Ready now")))))
      : null,
    ...q.upcoming.map((r) => h("p", { class: "hint-text" }, `${r.label} comes back after ${problemsWord(r.after)}.`)));
}

// ---------- Main column ----------

function renderMain(): void {
  const main = $("main");
  clearInterval(app.unlockTimer);
  if (app.mode === "goal" && !app.busy) return main.replaceChildren(goalCard());
  if (app.mode === "confidence" && app.assignment?.confidence && !app.busy) return main.replaceChildren(confidenceView(app.confidenceStage, app.assignment.confidence));
  if (app.mode === "summary" && app.summary && !app.busy) {
    main.replaceChildren(summaryView(app.summary));
    renderMath(main);
    return;
  }
  const v = app.view;
  if (!v) {
    main.replaceChildren(app.busy ? thinking() : emptyState());
    return;
  }
  const total = app.assignment?.problems.length ?? 0;
  const tag = v.kind === "discussion" ? "Not scored" : v.skillLabel;
  const where = v.kind === "review" ? "Review" : v.kind === "check" ? "Transfer Check" : `Problem ${v.position} of ${total}`;
  const head = h("div", { class: "problem-head" }, h("span", {}, where), h("span", { class: "tag" }, tag));
  const statement = h("p", { class: "statement" }, v.statement);
  const transcript = h("ol", { class: "transcript", "aria-live": "polite" }, ...v.transcript.map(entry));
  const parts: HTMLElement[] = [head, statement];
  if (v.kind === "discussion") {
    parts.push(h("p", { class: "notice" }, "This question doesn't have one right answer, so it isn't part of the game: no XP, skill, or Transfer Check. The tutor will still ask questions to help you think it through."));
  }
  parts.push(transcript);
  if (app.busy) parts.push(thinking());
  parts.push(composer(v));
  main.replaceChildren(...parts);
  renderMath(statement);
  renderMath(transcript);
  startHintCountdown(v);
  if (app.busy) main.querySelector(".thinking")?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
}

/**
 * A learner stuck long enough gets hints without attempting. The countdown updates the hint
 * button in place, so work typed in the meantime survives.
 */
function startHintCountdown(v: ProblemView): void {
  if (hintUnlocked(v) || !v.hintUnlocksAt || v.kind !== "homework" || v.phase !== "attempt") return;
  const unlocksAt = Date.parse(v.hintUnlocksAt);
  const tick = () => {
    const button = document.getElementById("hint-button") as HTMLButtonElement | null;
    const note = document.getElementById("hint-note");
    if (!button || !note) return clearInterval(app.unlockTimer);
    const left = unlocksAt - Date.now();
    if (left > 0) {
      button.textContent = `Hint in ${minutesLeft(left)}`;
      return;
    }
    clearInterval(app.unlockTimer);
    button.textContent = `Get hint ${v.hintLevel + 1} of ${v.maxHints}`;
    button.disabled = Boolean(app.busy);
    note.textContent = HINTS_FREE;
    toast("Hints are unlocked. Ask for one whenever you're ready.");
  };
  app.unlockTimer = window.setInterval(tick, 1000);
}

function entry(e: TranscriptEntry): HTMLElement {
  if (e.role === "tutor") {
    if (!e.tag) return h("li", { class: "note" }, e.text);
    const [cls, label] = e.tag === "hint" ? ["hint", "Hint"] : e.tag === "solution" ? ["solution", "Solution"] : ["not-quite", "Not Quite"];
    return h("li", { class: `note ${cls}` }, h("span", { class: "note-label" }, label), e.text);
  }
  if (e.role === "note") return h("li", { class: "event" }, e.text);
  if (e.role === "problem") return h("li", { class: "problem" }, h("span", { class: "label" }, "Transfer Check: a new problem, no hints"), h("span", {}, e.text));
  if (e.role === "correct") {
    const check = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    const badge = h("span", { class: "correct-badge" }, e.text);
    badge.insertAdjacentHTML("afterbegin", check);
    return h("li", { class: "correct" }, badge);
  }
  return h("li", { class: "work" }, e.text, e.xp ? h("span", { class: "xp-chip" }, `+${e.xp} XP`) : null);
}

/** A pending tutor note where the reply will land: three dots and what the tutor is doing. */
function thinking(): HTMLElement {
  return h("div", { class: "thinking", role: "status" },
    h("span", { class: "thinking-dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")),
    h("span", {}, BUSY_LABELS[app.busy] ?? "Working"));
}

function emptyState(): HTMLElement {
  if (app.assignment) {
    return h("section", { class: "empty" },
      h("h1", {}, "Pick a problem to keep going"),
      h("p", {}, "Choose a problem or a review from the list."));
  }
  return h("section", { class: "empty" },
    h("h1", {}, "Add your homework to start"),
    h("p", {}, "Paste the problems or upload a PDF or photo. Proximity Tutor works through them with you one step at a time: you try first, and hints are there when you're stuck."),
    h("div", { class: "actions" }, h("button", { class: "button primary", type: "button", onclick: openHomeworkDialog }, "Add homework")));
}

function goalCard(): HTMLElement {
  const a = app.assignment!;
  const presets = app.state?.goals ?? [];
  const other = h("input", { type: "text", id: "goal-other", "aria-label": "Your own goal", placeholder: "Write your own goal" }) as HTMLInputElement;
  const options = h("fieldset", { class: "goal-options" },
    h("legend", {}, "Pick one, or write your own"),
    ...presets.map((g, i) => h("label", {}, h("input", { type: "radio", name: "goal", value: g.id, checked: i === 0 }), h("span", {}, g.label))),
    h("label", {}, h("input", { type: "radio", name: "goal", value: "custom" }), other));
  other.addEventListener("focus", () => { (options.querySelector('input[value="custom"]') as HTMLInputElement).checked = true; });
  const set = async () => {
    const chosen = options.querySelector<HTMLInputElement>("input[name=goal]:checked")?.value ?? presets[0]?.id;
    const body = chosen === "custom" ? { goal: other.value.trim() } : { kind: chosen };
    if (chosen === "custom" && !other.value.trim()) return toast("Write your goal, or pick one of the options.");
    try {
      app.assignment = await api<Assignment>(`/api/assignments/${a.id}/goal`, body);
      renderSidebar();
      await openNext();
    } catch (err) {
      toast((err as Error).message);
    }
  };
  const skip = async () => {
    app.goalSkipped.add(a.id);
    await openNext();
  };
  return h("section", { class: "goal-card" },
    h("h1", {}, `What's your goal for ${a.title}?`),
    h("p", {}, "Choosing your own goal helps you plan your work. Reaching it earns 50 XP."),
    options,
    h("p", { class: "hint-text" }, "The tutor checks the goals above as you work and tells you the moment you reach one. A goal you write yourself, you check off when you wrap up."),
    h("div", { class: "actions" },
      h("button", { class: "button primary", type: "button", onclick: set }, "Set goal"),
      h("button", { class: "link", type: "button", onclick: skip }, "Skip for now")));
}

/**
 * A Confidence Check: rate each question type, then, at the end, see how the ratings compare with
 * the work. Calibration needs that comparison; a feeling of confidence alone often misleads (M1-08).
 */
function confidenceView(stage: Stage, c: ConfidenceView): HTMLElement {
  const a = app.assignment!;
  const saved = stage === "start" ? c.start : c.end;
  const level = (r: number | null | undefined) => CONFIDENCE_LEVELS.find(([v]) => v === r)?.[1] ?? "Not rated";
  const next = nextStep(a);
  const onward = next
    ? h("button", { class: "button primary", type: "button", onclick: next.run }, next.label === "Confidence Check" ? "Continue" : next.label)
    : h("button", { class: "button primary", type: "button", onclick: showSummary }, "Wrap up this homework");
  const head = h("div", { class: "problem-head" }, h("span", {}, "Confidence Check"));

  if (saved && stage === "end" && c.results) {
    return h("section", { class: "conf-view" }, head,
      h("h1", {}, "How your confidence compares with your work"),
      h("table", { class: "conf-results" },
        h("thead", {}, h("tr", {}, h("th", {}, "Question type"), h("th", {}, "Before"), h("th", {}, "Now"), h("th", {}, "Your work"))),
        h("tbody", {}, ...c.results.map((r) => h("tr", {},
          h("td", {}, r.label),
          h("td", {}, level(r.start)),
          h("td", {}, level(r.end)),
          h("td", {}, r.evidenceText, h("span", { class: `conf-note ${r.call}` }, r.note)))))),
      h("div", { class: "actions" }, onward));
  }
  if (saved) {
    return h("section", { class: "conf-view" }, head,
      h("h1", {}, "Saved"),
      h("p", {}, "You'll rate these again at the end and see how your confidence compares with your work."),
      h("ul", { class: "conf-saved" }, ...a.skills.map((s) => h("li", {}, h("span", {}, s.label), h("strong", {}, level(saved[s.id]))))),
      h("div", { class: "actions" }, onward));
  }

  const form = h("div", { class: "conf-form" }, ...a.skills.map((s) => h("fieldset", { class: "rating" },
    h("legend", {}, s.label),
    ...CONFIDENCE_LEVELS.map(([v, label]) => h("label", {}, h("input", { type: "radio", name: `rate-${s.id}`, value: v }), h("span", {}, label))))));
  const save = async (e: Event) => {
    const ratings: Record<string, number> = {};
    for (const s of a.skills) {
      const picked = form.querySelector<HTMLInputElement>(`input[name="rate-${s.id}"]:checked`);
      if (!picked) return toast(`Rate your confidence with ${s.label}.`);
      ratings[s.id] = Number(picked.value);
    }
    const button = e.currentTarget as HTMLElement;
    try {
      const before = app.state?.progress.xp ?? 0;
      await api(`/api/assignments/${a.id}/confidence`, { stage, ratings });
      await refresh();
      renderMain();
      const earned = (app.state?.progress.xp ?? 0) - before;
      if (earned > 0) xpBurst(earned, document.querySelector(".conf-view .button.primary") ?? button);
    } catch (err) {
      toast((err as Error).message);
    }
  };
  return h("section", { class: "conf-view" }, head,
    h("h1", {}, stage === "start" ? "How confident do you feel?" : "How confident do you feel now?"),
    h("p", {}, stage === "start"
      ? "Rate how confident you feel about each kind of problem in this homework. At the end you'll rate them again and see how your confidence compares with your work."
      : "You've finished every problem. Rate each kind of problem again, then see how your confidence compares with your work."),
    form,
    h("div", { class: "actions" }, h("button", { class: "button primary", type: "button", onclick: save }, "Save my ratings")));
}

function summaryView(s: Summary): HTMLElement {
  const reflection = h("textarea", { id: "reflection", rows: 4, placeholder: "For example: expanding the square carefully was the key; next time I'll check each step before asking for a hint." }) as HTMLTextAreaElement;
  reflection.value = s.reflection ?? "";
  const save = async () => {
    if (!reflection.value.trim()) return toast("Write a sentence or two first.");
    try {
      const before = app.state?.progress.xp ?? 0;
      app.summary = await api<Summary>(`/api/assignments/${app.assignment!.id}/reflection`, { text: reflection.value });
      await refresh();
      const earned = (app.state?.progress.xp ?? 0) - before;
      toast("Reflection saved.");
      renderMain();
      if (earned > 0) xpBurst(earned, document.querySelector(".summary-view .reflect .button.primary"));
    } catch (err) {
      toast((err as Error).message);
    }
  };
  const stat = (label: string, value: string) => [h("dt", {}, label), h("dd", {}, value)];
  const c = s.calibration;
  const xp = h("span", { class: "summary-xp-amount" }, `+${s.xp} XP`);
  countUp(xp, s.xp);
  return h("section", { class: "summary-view" },
    h("h1", {}, `Wrapping up ${s.title}`),
    h("div", { class: "summary-xp" }, xp, h("span", { class: "summary-xp-label" }, "earned in this homework")),
    h("dl", { class: "results" },
      h("div", { class: s.goal?.status === "met" ? "result met" : "result" }, h("dt", {}, "Your goal"), h("dd", {}, ...goalResult(s))),
      h("div", { class: "result" },
        h("dt", {}, "Confidence"),
        h("dd", {},
          h("strong", {}, c.total ? `${c.calibrated} of ${c.total}` : "Not rated"),
          h("span", {}, c.total ? "times your confidence matched your work." : "Rate how sure you are on each attempt to see how well it matches your work."),
          s.skillConfidence
            ? h("span", {}, `Across the Confidence Checks, your confidence rose on ${s.skillConfidence.rose} of ${s.skillConfidence.total} question types and matched your work on ${s.skillConfidence.matched} of ${s.skillConfidence.total}.`)
            : null))),
    h("dl", { class: "stats" },
      ...stat("Problems finished", `${s.finished} of ${s.problems}`),
      ...stat("Solved without hints", String(s.solvedIndependently)),
      ...stat("Hints used", String(s.hintsUsed)),
      ...(s.checks.total ? stat("Transfer Checks passed", `${s.checks.passed} of ${s.checks.total}`) : []),
      ...(s.reviews.total ? stat("Reviews right", `${s.reviews.right} of ${s.reviews.total}`) : []),
      ...(s.discussions ? stat("Discussion questions (not scored)", String(s.discussions)) : [])),
    h("p", { class: "next" }, s.next),
    h("div", { class: "reflect" },
      h("label", { for: "reflection" }, s.goal ? "Looking back at your goal: what worked, and what will you do differently next time?" : "What worked, and what will you do differently next time?"),
      reflection,
      h("div", { class: "actions" },
        h("button", { class: "button primary", type: "button", onclick: save }, s.reflection ? "Update reflection" : "Save reflection"),
        h("button", { class: "button", type: "button", onclick: () => openNext() }, "Back to problems")),
      s.reflection ? null : h("p", { class: "hint-text" }, "Your first reflection on each homework earns 5 XP.")));
}

/** Reached, incomplete (with where they stand), or, for a goal the learner wrote, their own check. */
function goalResult(s: Summary): Child[] {
  const g = s.goal;
  if (!g) return [h("strong", {}, "None set"), h("span", {}, "Set a goal on your next homework to plan your work.")];
  if (g.status === "met") return [h("strong", {}, "Reached"), h("span", {}, `${g.text}. +${g.xp} XP`)];
  if (g.tracked || g.status === "not_met") return [h("strong", {}, "Incomplete"), h("span", {}, g.progress ? `${g.text}. ${g.progress}` : g.text)];
  const check = (met: boolean) => async () => {
    try {
      app.summary = await api<Summary>(`/api/assignments/${app.assignment!.id}/goal-check`, { met });
      const reached = await refresh();
      renderMain();
      if (reached) celebrateGoal(reached);
    } catch (err) {
      toast((err as Error).message);
    }
  };
  return [
    h("span", {}, `${g.text}. Did you reach it?`),
    h("span", { class: "actions" },
      h("button", { class: "button primary", type: "button", onclick: check(true) }, "Yes, I reached it"),
      h("button", { class: "button", type: "button", onclick: check(false) }, "Incomplete")),
  ];
}

function hintUnlocked(v: ProblemView): boolean {
  return v.hintAvailable || (v.hintUnlocksAt !== null && Date.now() >= Date.parse(v.hintUnlocksAt) && v.hintLevel < v.maxHints);
}

function workArea(placeholder: string, disabled: boolean) {
  const text = h("textarea", { id: "work", rows: 4, placeholder, disabled }) as HTMLTextAreaElement;
  const confidence = h("fieldset", { class: "confidence" },
    h("legend", {}, "How sure are you?"),
    ...[["1", "Just guessing"], ["2", "Fairly sure"], ["3", "Certain"]].map(([value, label]) =>
      h("label", {}, h("input", { type: "radio", name: "confidence", value, disabled }), h("span", {}, label))));
  // Rating is optional; an unrated attempt simply isn't counted toward calibration.
  const read = () => {
    const picked = confidence.querySelector<HTMLInputElement>("input:checked")?.value;
    return { text: text.value, confidence: picked ? Number(picked) : undefined };
  };
  return { text, confidence, read };
}

function composer(v: ProblemView): HTMLElement {
  const disabled = Boolean(app.busy);
  if (v.phase === "done") return v.kind === "review" ? reviewDone(v) : problemDone(v);

  if (v.phase === "discuss") {
    const text = h("textarea", { id: "work", rows: 4, placeholder: "Write what you think and why. The tutor will ask about it.", disabled }) as HTMLTextAreaElement;
    const send = () => text.value.trim() && act("discuss", { text: text.value });
    text.addEventListener("keydown", (e) => submitOnCtrlEnter(e, send));
    return h("section", { class: "composer" },
      h("label", { for: "work" }, "Your thinking"),
      text,
      h("div", { class: "actions" },
        h("button", { class: "button primary", type: "button", disabled, onclick: send }, "Send"),
        h("button", { class: "button", type: "button", disabled, onclick: () => act("finish-discussion") }, "Mark as done")));
  }

  if (v.phase === "explain") {
    const text = h("textarea", { id: "work", rows: 4, placeholder: "For example: after dividing by h, the leftover h terms vanish as h goes to 0, because…", disabled }) as HTMLTextAreaElement;
    const send = () => text.value.trim() && act("explain", { text: text.value });
    text.addEventListener("keydown", (e) => submitOnCtrlEnter(e, send));
    return h("section", { class: "composer" },
      h("label", { for: "work" }, "Explain why this method works in your own words"),
      text,
      h("div", { class: "actions" },
        h("button", { class: "button primary", type: "button", disabled, onclick: send }, "Send explanation"),
        h("button", { class: "button", type: "button", disabled, onclick: () => act("skip-explanation") }, "Skip explanation")),
      h("p", { class: "hint-text" }, "Optional, but explaining earns XP and helps the method stick."));
  }

  if (v.phase === "transfer") {
    const work = workArea("Work the new problem on your own.", disabled);
    const check = () => {
      if (!work.text.value.trim()) return toast("Write a step first.");
      act("transfer", work.read());
    };
    work.text.addEventListener("keydown", (e) => submitOnCtrlEnter(e, check));
    return h("section", { class: "composer" },
      h("label", { for: "work" }, "Transfer Check: your work on the new problem"),
      h("p", { class: "hint-text" }, "No hints on this one, so it earns the most XP: 50 for a pass. It shows what you can do on your own and moves your skill the most. Miss it and you'll get a fresh one."),
      work.text,
      work.confidence,
      h("div", { class: "actions" },
        h("button", { class: "button primary", type: "button", disabled, onclick: check }, "Check my work"),
        v.skipTransferAvailable ? h("button", { class: "button", type: "button", disabled, onclick: () => act("skip-transfer") }, "Finish for now") : null),
      h("p", { class: "hint-text" }, `New problem ${v.transferTries + 1} of ${v.maxTransferTries}.`));
  }

  const review = v.kind === "review";
  const work = workArea(review ? "Work it from memory. You've solved one like this earlier." : "Write your next step or your whole attempt.", disabled);
  const check = () => {
    if (!work.text.value.trim()) return toast("Write a step first.");
    act("attempt", work.read());
  };
  work.text.addEventListener("keydown", (e) => submitOnCtrlEnter(e, check));
  if (review) {
    return h("section", { class: "composer" },
      h("label", { for: "work" }, "Your work"),
      h("p", { class: "hint-text" }, "One try, no hints. Pulling it from memory after a break is what makes it stick."),
      work.text,
      work.confidence,
      h("div", { class: "actions" }, h("button", { class: "button primary", type: "button", disabled, onclick: check }, "Check my work")));
  }
  const canHint = hintUnlocked(v);
  const hintNote = v.hintLevel >= v.maxHints
    ? "You've used every hint. Show Solution walks you through it, then you explain it back."
    : canHint ? HINTS_FREE : "";
  const hintLabel = canHint || !v.hintUnlocksAt
    ? `Get hint ${v.hintLevel + 1} of ${v.maxHints}`
    : `Hint in ${minutesLeft(Date.parse(v.hintUnlocksAt) - Date.now())}`;
  return h("section", { class: "composer" },
    h("label", { for: "work" }, "Your work"),
    work.text,
    work.confidence,
    h("div", { class: "actions" },
      h("button", { class: "button primary", type: "button", disabled, onclick: check }, "Check my work"),
      v.hintLevel < v.maxHints
        ? h("button", { id: "hint-button", class: "button", type: "button", disabled: disabled || !canHint, onclick: () => act("hint") }, hintLabel)
        : null,
      v.revealAvailable ? showSolution(disabled) : null),
    h("p", { id: "hint-note", class: "hint-text", "aria-live": "polite" }, hintNote));
}

/** When a question type comes back, if it's waiting its turn. */
function comesBack(skill: string): string | null {
  const upcoming = app.assignment?.reviews.upcoming.find((r) => r.skill === skill);
  return upcoming ? `${upcoming.label} comes back for review after ${problemsWord(upcoming.after)}.` : null;
}

function problemDone(v: ProblemView): HTMLElement {
  const next = nextAction();
  if (v.kind === "discussion") {
    return h("section", { class: "summary" },
      h("h2", {}, "Marked as done"),
      h("p", {}, "This one wasn't scored, so it doesn't change your XP or skills."),
      h("div", { class: "actions" }, h("button", { class: "button primary", type: "button", onclick: next.run }, next.label)));
  }
  if (v.kind === "check") {
    return h("section", { class: "summary" },
      h("h2", {}, v.transferPassed ? "Transfer Check passed" : "Transfer Check finished"),
      h("p", {}, v.transferPassed
        ? `You solved a new ${v.skillLabel} problem with no help, so your skill went up.`
        : `This one didn't click yet. ${v.revealAvailable ? "Show Solution walks you through it. " : ""}${comesBack(v.skill) ?? "Try another problem of this type before your next session."}`),
      h("div", { class: "actions" },
        h("button", { class: "button primary", type: "button", onclick: next.run }, next.label),
        v.revealAvailable ? showSolution(false) : null));
  }
  // Problems finished before Transfer Checks moved into the list still record their old check.
  const legacy = v.transferPassed === null ? null : v.transferPassed ? "You passed its Transfer Check too." : "Its Transfer Check didn't click yet.";
  const check = checkAfter(v);
  return h("section", { class: "summary" },
    h("h2", {}, v.solvedIndependently ? "Solved on your own" : "Solved with help"),
    h("p", {}, [legacy, check ? `That finishes the ${v.skillLabel} problems, so their Transfer Check is open.` : comesBack(v.skill)].filter(Boolean).join(" ") || "Explained and done."),
    h("div", { class: "actions" }, h("button", { class: "button primary", type: "button", onclick: next.run }, next.label)));
}

function reviewDone(v: ProblemView): HTMLElement {
  const next = nextAction();
  const back = comesBack(v.skill);
  return h("section", { class: "summary" },
    h("h2", {}, v.solvedIndependently ? "Review done: still got it" : "Review done"),
    h("p", {}, v.solvedIndependently
      ? back ?? "You pulled it from memory after working on other things. That's what makes it stick."
      : [v.revealAvailable ? "Show Solution walks you through it." : null, back].filter(Boolean).join(" ") || "Read the solution above, then try the next one fresh."),
    h("div", { class: "actions" },
      h("button", { class: "button primary", type: "button", onclick: next.run }, next.label),
      v.revealAvailable ? showSolution(false) : null));
}

/** The one way to see a full solution: the learner asks for it. */
function showSolution(disabled: boolean): HTMLElement {
  return h("button", { class: "button", type: "button", disabled, onclick: () => act("reveal") }, "Show Solution");
}

function submitOnCtrlEnter(e: KeyboardEvent, submit: () => unknown): void {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    submit();
  }
}

function focusComposer(): void {
  ($("work") as HTMLTextAreaElement | null)?.focus();
}

// ---------- Rewards ----------

/** Counts a "+N XP" label up from zero, once it's on the page. */
function countUp(el: HTMLElement, to: number): void {
  if (reducedMotion() || to <= 0) return;
  el.textContent = "+0 XP";
  const start = performance.now() + 200;
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / 1000));
    el.textContent = `+${Math.round(to * (1 - (1 - t) ** 3))} XP`;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Earned XP pops up out of the entry that earned it, then the running total in the header counts up. */
function xpBurst(amount: number, anchor: Element | null): void {
  const rect = (anchor ?? $("main")).getBoundingClientRect();
  const burst = h("div", { class: "xp-burst", "aria-hidden": "true" }, `+${amount} XP`);
  burst.style.left = `${rect.left + rect.width / 2}px`;
  burst.style.top = `${Math.max(8, rect.top - 44)}px`;
  document.body.append(burst);
  burst.addEventListener("animationend", () => burst.remove());
  bumpTotal();
  announce(`Plus ${amount} XP.`);
}

function bumpTotal(): void {
  const total = $("xp-text");
  total.classList.remove("bump");
  void total.offsetWidth; // restart the pulse if XP arrives twice in a row
  total.classList.add("bump");
}

/**
 * Reaching a goal the learner chose is the biggest moment in a session: a gold star with the
 * goal and its XP counting up, a burst of confetti, then a notification that stays a while.
 */
function celebrateGoal(goal: GoalView): void {
  celebrate(90);
  const amount = h("span", {}, reducedMotion() ? `+${goal.xp}` : "+0");
  const star = '<svg viewBox="0 0 100 100" width="96" height="96" aria-hidden="true"><path d="M50 6l12.9 28.2 30.8 3.4-23 20.8 6.4 30.3L50 73.3 22.9 88.7l6.4-30.3-23-20.8 30.8-3.4z"/><path class="tick" d="M34 51l11 11 21-23"/></svg>';
  const medal = h("div", { class: "goal-burst-star" });
  medal.insertAdjacentHTML("afterbegin", star);
  const card = h("div", { class: "goal-burst", "aria-hidden": "true" },
    medal,
    h("p", { class: "goal-burst-title" }, "Goal reached"),
    h("p", { class: "goal-burst-goal" }, goal.text),
    h("p", { class: "goal-burst-xp" }, amount, " XP"));
  document.body.append(card);
  announce(`Goal reached: ${goal.text}. Plus ${goal.xp} XP.`);
  bumpTotal();
  if (!reducedMotion()) {
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start - 350) / 900);
      amount.textContent = `+${Math.max(0, Math.round(goal.xp * (1 - (1 - Math.max(0, t)) ** 3)))}`;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    card.classList.add("leaving");
    setTimeout(() => card.remove(), 350);
    toast(`Goal reached: ${goal.text}. +${goal.xp} XP`, 7000);
  };
  card.addEventListener("click", close);
  setTimeout(close, 3800);
}

function celebrate(pieces = 36): void {
  if (reducedMotion()) return;
  const colors = ["var(--highlight)", "var(--ink)", "var(--solved)"];
  const burst = h("div", { class: "confetti", "aria-hidden": "true" },
    ...Array.from({ length: pieces }, (_, i) => h("i", {
      style: `left:${Math.random() * 100}%;background:${colors[i % 3]};animation-delay:${Math.random() * 0.4}s`,
    })));
  document.body.append(burst);
  setTimeout(() => burst.remove(), 2400);
}

// ---------- Dialogs ----------

function openHomeworkDialog(): void {
  const readsFiles = app.state?.readsFiles ?? false;
  const file = $("homework-file") as HTMLInputElement;
  file.disabled = !readsFiles;
  $("homework-file-note").textContent = readsFiles ? "" : "The AI tool you picked can't read files. Paste the problem text instead.";
  ($("homework-dialog") as HTMLDialogElement).showModal();
}

async function submitHomework(e: Event): Promise<void> {
  e.preventDefault();
  const dialog = $("homework-dialog") as HTMLDialogElement;
  const text = ($("homework-text") as HTMLTextAreaElement).value;
  const file = ($("homework-file") as HTMLInputElement).files?.[0];
  if (!text.trim() && !file) return toast("Paste the problems or choose a file.");
  dialog.close();
  app.view = null;
  app.mode = "problem";
  let added = "";
  await busy("upload", async () => {
    const body: Record<string, unknown> = { text };
    if (file) body.file = { name: file.name, data: await toBase64(file) };
    added = (await api<{ id: string }>("/api/assignments", body)).id;
    ($("homework-form") as HTMLFormElement).reset();
    await refresh();
  });
  // Opened only after the upload releases the busy lock, since opening takes the lock too.
  if (added) await selectAssignment(added);
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function changeRunner(e: Event): Promise<void> {
  const select = e.target as HTMLSelectElement;
  try {
    await api("/api/runner", { id: select.value });
    await refresh();
    toast(`Now tutoring with ${select.selectedOptions[0].textContent}.`);
  } catch (err) {
    toast((err as Error).message);
    await refresh();
  }
}

// ---------- Start ----------

$("add-homework").addEventListener("click", () => {
  $("settings").hidePopover();
  openHomeworkDialog();
});
// The panel is fixed to the viewport, so it drops from wherever the menu button sits right now.
$("settings").addEventListener("beforetoggle", (e) => {
  if ((e as ToggleEvent).newState !== "open") return;
  $("settings").style.top = `${Math.max(8, $("settings-button").getBoundingClientRect().bottom + 6)}px`;
  app.confirmingRestart = false;
  renderRestart();
});
$("homework-form").addEventListener("submit", submitHomework);
$("homework-cancel").addEventListener("click", () => ($("homework-dialog") as HTMLDialogElement).close());
$("why").addEventListener("click", () => ($("why-dialog") as HTMLDialogElement).showModal());
$("runner").addEventListener("change", changeRunner);

try {
  await refresh();
  renderMain();
  const latest = app.state?.assignments[0];
  if (latest) await selectAssignment(latest.id);
} catch (err) {
  toast((err as Error).message);
}
