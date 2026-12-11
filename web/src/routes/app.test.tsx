// The app as a learner meets it: real routes and cache, against a stubbed server.

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { api } from "@/api/client";
import type { ConfidenceResult, ConfidenceView, ProblemView } from "@/lib/types";
import { appState, assignment, goalMet, lessonView, ownGoal, problem, problemSummary, stubApi, summary } from "@/test/fixtures";
import { renderApp } from "@/test/render-app";

type Replies = Partial<typeof api>;

const box = (name: RegExp = /your work/i) => screen.getByRole("textbox", { name });
const findBox = (name: RegExp = /your work/i) => screen.findByRole("textbox", { name });
const inMain = () => within(screen.getByRole("main"));
const findInMain = async () => within(await screen.findByRole("main"));

/** Renders the app and waits for the first problem's answer box. */
async function atProblem(replies: Replies = {}) {
  const server = stubApi(replies);
  const app = renderApp();
  await findBox();
  return { ...app, server };
}

/** A reply the test finishes by hand. */
function heldReply<T>() {
  let finish = (_: T): void => {};
  const reply = new Promise<T>((resolve) => {
    finish = resolve;
  });
  return { reply, finish: (value: T) => { finish(value); } };
}

describe("with no homework", () => {
  const noHomework: Replies = { state: () => Promise.resolve(appState({ assignments: [] })) };

  it("invites the learner to add some, with no skills or explanation yet", async () => {
    stubApi(noHomework);
    renderApp();
    expect(await screen.findByRole("heading", { name: "Add your homework to start" })).toBeInTheDocument();
    expect(screen.queryByText("Skills")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /just tell me the answer/ })).not.toBeInTheDocument();
  });

  async function openDialog(replies: Replies) {
    const server = stubApi({ ...noHomework, ...replies });
    const { user } = renderApp();
    await user.click(await screen.findByRole("button", { name: "Add homework" }));
    const dialog = within(screen.getByRole("dialog"));
    return { server, user, dialog };
  }

  it("needs something to read before adding homework", async () => {
    const { server, user, dialog } = await openDialog({});
    await user.click(dialog.getByRole("button", { name: "Add homework" }));
    expect(await screen.findByText("Paste the problems or choose a file.")).toBeInTheDocument();
    expect(server.addHomework).not.toHaveBeenCalled();
  });

  it("adds pasted homework and asks for a goal", async () => {
    const { server, user, dialog } = await openDialog({ assignment: () => Promise.resolve(assignment({ goal: null })) });
    await user.type(dialog.getByLabelText("Paste the problems"), "1. Find f'(x)");
    await user.click(dialog.getByRole("button", { name: "Add homework" }));
    expect(await screen.findByRole("heading", { name: "What's your goal for Calc 3?" })).toBeInTheDocument();
    expect(server.addHomework).toHaveBeenCalledWith({ text: "1. Find f'(x)", file: null });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("uploads a file", async () => {
    const { server, user, dialog } = await openDialog({ assignment: () => Promise.resolve(assignment()) });
    await user.upload(dialog.getByLabelText("Or upload a PDF or photo"), new File(["x^2"], "hw.png", { type: "image/png" }));
    await user.click(dialog.getByRole("button", { name: "Add homework" }));
    await findBox();
    expect(server.addHomework).toHaveBeenCalledWith({ text: "", file: { name: "hw.png", data: "eF4y" } });
  });

  it("keeps the dialog open while the tutor reads, and everything in it if that fails", async () => {
    const held = heldReply<{ id: string }>();
    const { user, dialog } = await openDialog({ addHomework: () => held.reply.then(() => Promise.reject(new Error("That wasn't homework."))) });
    await user.type(dialog.getByLabelText("Paste the problems"), "a recipe");
    await user.click(dialog.getByRole("button", { name: "Add homework" }));
    expect(await dialog.findByText("Reading Your Homework")).toBeInTheDocument();
    expect(dialog.getByLabelText("Paste the problems")).toBeDisabled();

    held.finish({ id: "a1" });
    expect(await screen.findByText("That wasn't homework.")).toBeInTheDocument();
    expect(dialog.getByLabelText("Paste the problems")).toHaveValue("a recipe");
    expect(dialog.getByRole("button", { name: "Add homework" })).toBeEnabled();
  });

  it("explains when the AI tool can't read files", async () => {
    const { dialog } = await openDialog({ state: () => Promise.resolve(appState({ assignments: [], readsFiles: false })) });
    expect(dialog.getByText("The AI tool you picked can't read files. Paste the problem text instead.")).toBeInTheDocument();
    expect(dialog.getByLabelText("Or upload a PDF or photo")).toBeDisabled();
  });
});

describe("working a problem", () => {
  it("renders the statement's math with KaTeX", async () => {
    await atProblem();
    expect(screen.getByRole("main").querySelector(".katex")).toBeInTheDocument();
  });

  it("keeps a draft and its confidence through a hint", async () => {
    const { user } = await atProblem({ move: () => Promise.resolve(problem({ hintLevel: 1, transcript: [{ role: "tutor", text: "Bring the exponent down.", tag: "hint", level: 1 }] })) });
    await user.type(box(), "I think 2x");
    await user.click(screen.getByRole("radio", { name: "Fairly sure" }));
    await user.click(screen.getByRole("button", { name: "Get hint 1 of 3" }));

    expect(await screen.findByText("Bring the exponent down.")).toBeInTheDocument();
    expect(screen.getByText("Hint 1 of 3: The Idea")).toBeInTheDocument();
    expect(box()).toHaveValue("I think 2x");
    expect(screen.getByRole("radio", { name: "Fairly sure" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Get hint 2 of 3" })).toBeInTheDocument();
  });

  it("sends the draft, then clears it and the confidence", async () => {
    const { user, server } = await atProblem({ move: () => Promise.resolve(problem({ transcript: [{ role: "learner", text: "2x", xp: 0 }, { role: "tutor", text: "What about the power?", tag: "notQuite" }] })) });
    await user.type(box(), "2x");
    await user.click(screen.getByRole("radio", { name: "Certain" }));
    await user.click(screen.getByRole("button", { name: "Check my work" }));

    expect(await screen.findByText("Not Quite")).toBeInTheDocument();
    expect(server.move).toHaveBeenCalledWith("p1", { kind: "attempt", text: "2x", confidence: 3 });
    await waitFor(() => {
      expect(box()).toHaveValue("");
    });
    expect(screen.getByRole("radio", { name: "Certain" })).not.toBeChecked();
  });

  it("sends with no confidence when none was chosen, and on Ctrl+Enter", async () => {
    const { user, server } = await atProblem();
    expect(screen.getByRole("radio", { name: "Just guessing" })).not.toBeChecked();
    await user.type(box(), "2x{Control>}{Enter}{/Control}");
    await waitFor(() => {
      expect(server.move).toHaveBeenCalledWith("p1", { kind: "attempt", text: "2x", confidence: null });
    });
  });

  it("keeps the draft if the send fails", async () => {
    const { user } = await atProblem({ move: () => Promise.reject(new Error("The model timed out.")) });
    await user.type(box(), "2x");
    await user.click(screen.getByRole("button", { name: "Check my work" }));
    expect(await screen.findByText("The model timed out.")).toBeInTheDocument();
    expect(box()).toHaveValue("2x");
  });

  it("asks for a step rather than sending nothing", async () => {
    const { user, server } = await atProblem();
    await user.click(screen.getByRole("button", { name: "Check my work" }));
    expect(await screen.findByText("Write a step first.")).toBeInTheDocument();
    expect(server.move).not.toHaveBeenCalled();
  });

  it("shows what the tutor is doing, and locks the box meanwhile", async () => {
    const held = heldReply<ProblemView>();
    const { user } = await atProblem({ move: () => held.reply });
    await user.click(screen.getByRole("button", { name: "Get hint 1 of 3" }));
    expect(await screen.findByText("Writing a Hint")).toBeInTheDocument();
    expect(box()).toBeDisabled();
    held.finish(problem());
    await waitFor(() => {
      expect(screen.queryByText("Writing a Hint")).not.toBeInTheDocument();
    });
    expect(box()).toBeEnabled();
    await waitFor(() => {
      expect(box()).toHaveFocus();
    });
  });

  it("remembers a reply in progress when the learner leaves and comes back", async () => {
    const held = heldReply<ProblemView>();
    const twoProblems: Replies = {
      assignment: () => Promise.resolve(assignment({ problems: [problemSummary(), problemSummary({ id: "p2", position: 2 })] })),
      openProblem: (id) => Promise.resolve(problem({ id })),
      move: () => held.reply,
    };
    const { user } = await atProblem(twoProblems);
    await user.click(screen.getByRole("button", { name: "Get hint 1 of 3" }));
    await screen.findByText("Writing a Hint");

    await user.click(screen.getByRole("link", { name: /^Problem 2/ }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /^Problem 2/ })).toHaveAttribute("aria-current", "page");
    });
    expect(await findBox()).toBeEnabled();
    expect(screen.queryByText("Writing a Hint")).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /^Problem 1/ }));
    expect(await screen.findByText("Writing a Hint")).toBeInTheDocument();
    expect(await findBox()).toBeDisabled();

    held.finish(problem({ hintLevel: 1, transcript: [{ role: "tutor", text: "Bring the exponent down.", tag: "hint", level: 1 }] }));
    expect(await screen.findByText("Bring the exponent down.")).toBeInTheDocument();
  });

  it("shows Correct and pops up the XP it earned", async () => {
    const solved = problem({ phase: "done", outcome: "solo", transcript: [{ role: "learner", text: "2x", xp: 25 }, { role: "correct", text: "Correct" }] });
    const { user, server } = await atProblem({ move: () => Promise.resolve(solved) });
    server.state.mockResolvedValue(appState({ progress: { xp: 25, calibration: { calibrated: 0, total: 0 } } }));
    await user.type(box(), "2x");
    await user.click(screen.getByRole("button", { name: "Check my work" }));

    expect(await screen.findByText("Correct")).toBeInTheDocument();
    expect(screen.getByText("Correct")).toHaveClass("animate-correct-pop");
    const [chip, pop] = screen.getAllByText("+25 XP"); // the chip, and the pop-up rising from it
    expect(chip).toBeInTheDocument();
    expect(pop).toHaveClass("animate-xp-rise");
    expect(await screen.findByText("25 XP")).toHaveClass("animate-xp-bump");

    if (pop) fireEvent.animationEnd(pop);
    expect(screen.getAllByText("+25 XP")).toHaveLength(1);
  });

  it("doesn't replay the rewards on work already done", async () => {
    stubApi({ openProblem: () => Promise.resolve(problem({ phase: "explain", outcome: "solo", transcript: [{ role: "learner", text: "2x", xp: 25 }, { role: "correct", text: "Correct" }] })) });
    renderApp();
    expect(await screen.findByText("Correct")).not.toHaveClass("animate-correct-pop");
    expect(screen.getAllByText("+25 XP")).toHaveLength(1);
  });

  it("offers an optional explanation, and skipping it finishes the problem", async () => {
    const server = stubApi({
      openProblem: () => Promise.resolve(problem({ phase: "explain" })),
      move: () => Promise.resolve(problem({ phase: "done", outcome: "solo" })),
    });
    const { user } = renderApp();
    expect(await findBox(/explain why this method works/i)).toBeInTheDocument();
    expect(screen.getByText("Optional. You earn XP for a real try, then more for a key idea, the steps, why the method works, and where else it applies.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Skip explanation" }));
    expect(await screen.findByRole("heading", { name: "Solved on your own" })).toBeInTheDocument();
    expect(server.move).toHaveBeenCalledWith("p1", { kind: "skip-explanation" });
  });

  it("holds a hint back for a minute once the skill is past halfway, and says why", async () => {
    const opensAt = new Date(Date.now() + 42_000).toISOString();
    stubApi({ openProblem: () => Promise.resolve(problem({ hint: { status: "waiting", opensAt } })) });
    renderApp();
    const button = await screen.findByRole("button", { name: /^Hint 1 of 3 in 0:4[12]$/ });
    expect(button).toBeDisabled();
    expect(screen.getByText("You're past halfway on this skill, so hints wait a minute.")).toBeInTheDocument();
  });

  it("opens a faded hint once its minute is up", async () => {
    stubApi({ openProblem: () => Promise.resolve(problem({ hint: { status: "waiting", opensAt: new Date(Date.now() - 1000).toISOString() } })) });
    renderApp();
    expect(await screen.findByRole("button", { name: "Get hint 1 of 3" })).toBeEnabled();
  });

  it("offers no hints on a Transfer Check", async () => {
    stubApi({ openProblem: () => Promise.resolve(problem({ kind: "check", phase: "transfer", skipTransferAvailable: true })) });
    renderApp();
    expect(await screen.findByText("New problem 1 of 3.")).toBeInTheDocument();
    expect(inMain().getByText("Transfer Check")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /hint/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finish for now" })).toBeInTheDocument();
  });

  it("marks a discussion question as outside the game", async () => {
    stubApi({ openProblem: () => Promise.resolve(problem({ kind: "discussion", phase: "discuss", skillLabel: "Discussion" })) });
    renderApp();
    expect(await screen.findByRole("button", { name: "Mark as done" })).toBeInTheDocument();
    expect(inMain().getByText("Not scored")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("isn't part of the game");
  });

  it("never carries a draft to the next step", async () => {
    const { user } = await atProblem({ move: () => Promise.resolve(problem({ phase: "explain" })) });
    await user.type(box(), "2x");
    await user.click(screen.getByRole("button", { name: "Check my work" }));
    expect(await findBox(/explain why/i)).toHaveValue("");
  });
});

describe("rewards for explanations and the feeling of being sure", () => {
  it("shows which parts of an explanation earned XP, and which are left", async () => {
    const graded = problem({
      phase: "done",
      transcript: [
        { role: "learner", text: "the h cancels", xp: 7 },
        {
          role: "grade",
          criteria: [
            { criterion: "engaged", met: true, xp: 2 },
            { criterion: "idea", met: true, xp: 2 },
            { criterion: "steps", met: true, xp: 3 },
            { criterion: "connected", met: false, xp: 4 },
            { criterion: "beyond", met: false, xp: 4 },
          ],
        },
        { role: "tutor", text: "Say why dividing by h first is allowed.", tag: null },
      ],
    });
    stubApi({ openProblem: () => Promise.resolve(graded) });
    renderApp();
    const grade = await screen.findByRole("list", { name: "How your explanation was graded" });
    expect(grade).toHaveTextContent("A real try at explaining it+2 XPearned");
    expect(grade).toHaveTextContent("Names a key idea+2 XPearned");
    expect(grade).toHaveTextContent("Explains the steps+3 XPearned");
    expect(grade).toHaveTextContent("Says why the method works+4 XPnot earned");
    expect(grade).toHaveTextContent("Says where else it applies+4 XPnot earned");
  });

  it("gives an off-topic explanation one more try, and asks a Transfer Check what carried over", async () => {
    stubApi({ openProblem: () => Promise.resolve(problem({ kind: "check", phase: "explain", outcome: "solo", explainRetry: true })) });
    renderApp();
    expect(await findBox(/explain why the method works on this new problem/i)).toBeInTheDocument();
    expect(screen.getByText("That didn't explain the method yet. One more try: say why the steps you used work.")).toBeInTheDocument();
  });
});

describe("the progress and XP bars", () => {
  it("show how far along the homework is and XP out of the most it can pay", async () => {
    stubApi({ assignment: () => Promise.resolve(assignment({ progress: { done: 3, total: 7 }, xp: { earned: 120, possible: 400 } })) });
    renderApp();
    expect(await screen.findByRole("progressbar", { name: "Progress" })).toHaveAttribute("aria-valuetext", "3 of 7 done");
    expect(screen.getByText("3 of 7 done")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "XP" })).toHaveAttribute("aria-valuenow", "30");
    expect(screen.getByText("120 of 400 XP")).toBeInTheDocument();
  });

  it("say when everything is done", async () => {
    stubApi({ assignment: () => Promise.resolve(assignment({ progress: { done: 7, total: 7 }, xp: { earned: 400, possible: 400 } })) });
    renderApp();
    expect(await screen.findByText("All done")).toHaveClass("text-solved");
  });
});

describe("the homework list", () => {
  const listed = (overrides: Parameters<typeof assignment>[0] = {}) =>
    assignment({
      problems: [problemSummary({ phase: "done" }), problemSummary({ id: "p2", position: 2, skill: "chain" }), problemSummary({ id: "p3", position: 3, kind: "discussion", skill: "discussion" })],
      checks: [{ skill: "power", label: "Power rule", afterPosition: 1, status: "locked" }],
      confidence: { start: { status: "done", ratings: { power: 2 } }, end: { status: "locked" }, lastPosition: 3 },
      ...overrides,
    });
  const list: Replies = {
    assignment: () => Promise.resolve(listed()),
    openProblem: (id) => Promise.resolve(problem({ id, position: 2 })),
  };

  it("lists Confidence Checks, problems, and Transfer Checks in order, with their status", async () => {
    await atProblem(list);
    const rows = within(screen.getByRole("navigation", { name: "Homework" })).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows[0]).toContain("Goal");
    expect(rows[0]).toContain("Solve at least one problem without hints");
    expect(rows[1]).toContain("Confidence Check");
    expect(rows[1]).toContain("Done");
    expect(rows[2]).toContain("Problem 1, Power rule, done");
    expect(rows[3]).toContain("Opens after problem 1");
    expect(rows.at(-2)).toContain("Opens after problem 3");
    expect(rows.at(-1)).toContain("Wrap up this homework");
    expect(rows.some((row) => row?.includes("Ready"))).toBe(false);
  });

  it("colors each question type's rows to match its square and bar in the skills rail", async () => {
    const skills = [{ id: "power", label: "Power rule", percent: 20 }, { id: "chain", label: "Chain rule", percent: 0 }];
    await atProblem({ ...list, assignment: () => Promise.resolve(listed({ skills })) });
    const nav = within(screen.getByRole("navigation", { name: "Homework" }));
    const typeOf = (row: HTMLElement) => row.querySelector("[data-type]")?.getAttribute("data-type") ?? null;
    const rows = nav.getAllByRole("listitem");
    const row = (text: string): HTMLElement => {
      const found = rows.find((r) => r.textContent.includes(text));
      if (!found) throw new Error(`No row with ${text}`);
      return found;
    };

    expect(typeOf(row("Problem 1"))).toBe("1");
    expect(typeOf(row("Problem 2"))).toBe("2");
    expect(typeOf(row("Transfer Check: Power rule")), "its TC mark and stripe wear the type's color").toBe("1");
    expect(typeOf(row("Problem 3"))).toBeNull();
    expect(typeOf(row("Goal"))).toBeNull();
    expect(nav.getByRole("link", { name: /^Problem 2, Chain rule/ })).toBeInTheDocument();

    const rail = within(screen.getByRole("complementary", { name: "Skills" }));
    expect(rail.getByText("Power rule").closest("li")).toHaveAttribute("data-type", "1");
    expect(rail.getByText("Chain rule").closest("li")).toHaveAttribute("data-type", "2");
  });

  it("keeps a closed Transfer Check shut", async () => {
    await atProblem(list);
    expect(screen.getByText("Transfer Check: Power rule")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Transfer Check on Power rule/ })).not.toBeInTheDocument();
  });

  it("marks the problem on screen, and shows the explain step only once a mistake asks for one", async () => {
    await atProblem(list);
    expect(screen.getByRole("link", { name: /^Problem 2/ })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("list", { name: "Steps for this problem" })).not.toBeInTheDocument();
  });

  it("shows the explain step on a problem waiting for its explanation", async () => {
    const explaining = assignment({ problems: [problemSummary({ phase: "explain" })] });
    stubApi({ assignment: () => Promise.resolve(explaining), openProblem: () => Promise.resolve(problem({ phase: "explain" })) });
    renderApp();
    expect(await screen.findByRole("list", { name: "Steps for this problem" })).toHaveTextContent("Solve ✓·Explain");
  });

  it("marks the skill of the problem on screen", async () => {
    await atProblem();
    expect(screen.getByText("Power rule", { selector: "aside div" }).closest("li")).toHaveAttribute("aria-current", "true");
  });

  it("shows a skill bar with no number", async () => {
    await atProblem();
    expect(screen.getByRole("progressbar", { name: "Power rule mastery" })).toHaveAttribute("aria-valuenow", "20");
    expect(screen.queryByText(/20\s*%/)).not.toBeInTheDocument();
  });

  it("switches problems by URL, and only asks the server once for each", async () => {
    const { user, server } = await atProblem({ ...list, openProblem: (id) => Promise.resolve(problem({ id, position: 2, statement: `Statement of ${id}` })) });
    await user.click(screen.getByRole("link", { name: /^Problem 1/ }));
    expect(await inMain().findByText("Statement of p1")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /^Problem 2/ }));
    expect(await inMain().findByText("Statement of p2")).toBeInTheDocument();
    expect(server.openProblem.mock.calls.map(([id]) => id)).toEqual(["p2", "p1"]);
  });

  it("shows a note while a problem is being prepared", async () => {
    const held = heldReply<ProblemView>();
    const { user } = await atProblem({ ...list, openProblem: (id) => (id === "p1" ? held.reply : Promise.resolve(problem({ id }))) });
    await user.click(screen.getByRole("link", { name: /^Problem 1/ }));
    expect(await screen.findByText("Preparing This Problem")).toBeInTheDocument();
    held.finish(problem({ statement: "Prepared." }));
    expect(await inMain().findByText("Prepared.")).toBeInTheDocument();
  });
});

describe("reviews", () => {
  const reviews = { due: [{ skill: "power", label: "Power rule", inProgress: false }], upcoming: [{ skill: "chain", label: "Chain rule", afterPosition: 1 }] };
  const list: Replies = { assignment: () => Promise.resolve(assignment({ reviews })) };
  const review = (overrides: Partial<ProblemView> = {}) => problem({ id: "r1", kind: "review", ...overrides });

  it("lists each review as an R line where it comes due", async () => {
    await atProblem({ ...list, startVariant: () => Promise.resolve(problem({ id: "r1" })) });
    const rows = within(screen.getByRole("navigation", { name: "Homework" })).getAllByRole("listitem").map((row) => row.textContent ?? "");
    const due = rows.findIndex((row) => row.includes("Review: Power rule"));
    const problem1 = rows.findIndex((row) => row.includes("Problem 1"));
    const upcoming = rows.findIndex((row) => row.includes("Review: Chain rule"));
    expect(due).toBeLessThan(problem1);
    expect(upcoming).toBeGreaterThan(problem1);
    expect(rows[upcoming]).toContain("Opens after problem 1");
    expect(screen.getByRole("link", { name: /Review of Power rule, ready/ })).toHaveAttribute("href", "/homework/a1/reviews/power");
    expect(screen.queryByText(/comes back after/)).not.toBeInTheDocument();
  });

  it("writes the review once, then gives one try with no hints", async () => {
    const held = heldReply<ProblemView>();
    const server = stubApi({ ...list, startVariant: () => held.reply });
    renderApp();
    expect(await screen.findByText("Writing a Review Problem")).toBeInTheDocument();
    held.finish(review());
    expect(await screen.findByText("One try, no hints. Pulling it from memory after a break is what makes it stick.")).toBeInTheDocument();
    expect(server.startVariant).toHaveBeenCalledOnce();
    expect(server.startVariant).toHaveBeenCalledWith("a1", "review", "power");
    expect(server.openProblem).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /hint/i })).not.toBeInTheDocument();
  });

  it("offers the solution after a miss", async () => {
    stubApi({ ...list, startVariant: () => Promise.resolve(review({ phase: "done", outcome: "missed", revealAvailable: true })) });
    renderApp();
    expect(await screen.findByRole("heading", { name: "Review done" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show Solution" })).toBeInTheDocument();
  });
});

describe("finishing a problem", () => {
  const onScreen = (view: Partial<ProblemView>): Replies => ({ openProblem: () => Promise.resolve(problem({ phase: "done", ...view })) });

  it("says a passed Transfer Check raised the skill", async () => {
    stubApi(onScreen({ kind: "check", outcome: "solo" }));
    renderApp();
    expect(await screen.findByRole("heading", { name: "Transfer Check passed" })).toBeInTheDocument();
    expect(screen.getByText("You solved a new Power rule problem with no help, so your skill went up.")).toBeInTheDocument();
  });

  it("offers the solution after a missed Transfer Check", async () => {
    stubApi(onScreen({ kind: "check", outcome: "missed", revealAvailable: true }));
    renderApp();
    expect(await screen.findByRole("heading", { name: "Transfer Check finished" })).toBeInTheDocument();
    expect(screen.getByText(/Show Solution walks you through it\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show Solution" })).toBeInTheDocument();
  });

  it("says nothing about help: a solve with help gets no heading", async () => {
    stubApi(onScreen({ outcome: "helped" }));
    renderApp("/homework/a1/problems/p1");
    expect(await (await findInMain()).findByRole("link", { name: "Wrap up this homework" })).toBeInTheDocument();
    expect(screen.queryByText("Solved with help")).not.toBeInTheDocument();
    expect(screen.queryByText(/That finishes/)).not.toBeInTheDocument();
  });

  it("leads to the Transfer Check when that finishes the question type", async () => {
    const withCheck = assignment({
      problems: [problemSummary({ phase: "done" })],
      checks: [{ skill: "power", label: "Power rule", afterPosition: 1, status: "open" }],
    });
    const server = stubApi({ assignment: () => Promise.resolve(withCheck), ...onScreen({ outcome: "solo" }) });
    const { user } = renderApp("/homework/a1/problems/p1");
    await user.click(await (await findInMain()).findByRole("link", { name: "Go To Transfer Check" }));
    await waitFor(() => {
      expect(server.startVariant).toHaveBeenCalledWith("a1", "check", "power");
    });
  });

  it("wraps up when nothing is left", async () => {
    stubApi(onScreen({ outcome: "solo" }));
    const { user } = renderApp("/homework/a1/problems/p1");
    await user.click(await (await findInMain()).findByRole("link", { name: "Wrap up this homework" }));
    expect(await screen.findByRole("heading", { name: "Wrapping up Calc 3" })).toBeInTheDocument();
  });

  it("saves confetti for goals and the wrap-up: a solve without hints gets none", async () => {
    const { user } = await atProblem({ move: () => Promise.resolve(problem({ phase: "done", outcome: "solo" })) });
    await user.type(box(), "2x");
    await user.click(screen.getByRole("button", { name: "Check my work" }));
    expect(await screen.findByRole("heading", { name: "Solved on your own" })).toBeInTheDocument();
    expect(document.querySelectorAll(".animate-fall")).toHaveLength(0);
  });
});

describe("goals", () => {
  const noGoal: Replies = { assignment: () => Promise.resolve(assignment({ goal: null })) };

  it("preselects the first goal, saves it, and moves on to the work", async () => {
    const server = stubApi(noGoal);
    const { user } = renderApp();
    expect(await screen.findByRole("radio", { name: "Solve at least one problem without hints" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Set goal" }));
    expect(await findBox()).toBeInTheDocument();
    expect(server.setGoal).toHaveBeenCalledWith("a1", { kind: "solo" });
  });

  it("offers only the preset goals, and puts the goal first in the list as G", async () => {
    stubApi(noGoal);
    renderApp();
    expect(await screen.findByRole("heading", { name: "What's your goal for Calc 3?" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your own goal" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(within(screen.getByRole("navigation", { name: "Homework" })).getByRole("link", { name: /Goal, not set/ })).toHaveAttribute("href", "/homework/a1/goal");
  });

  it("shows a set goal on its G line, done once reached", async () => {
    stubApi({ assignment: () => Promise.resolve(assignment({ goal: goalMet() })) });
    renderApp();
    const nav = within(await screen.findByRole("navigation", { name: "Homework" }));
    expect(await nav.findByText("Goal, reached")).toBeInTheDocument();
    expect(nav.getByText("Reached")).toBeInTheDocument();
  });

  it("asks once: a skipped goal isn't offered again", async () => {
    const server = stubApi(noGoal);
    const { user, router } = renderApp();
    await user.click(await screen.findByRole("link", { name: "Skip for now" }));
    expect(await findBox()).toBeInTheDocument();
    await router.navigate("/homework/a1");
    await findBox();
    expect(screen.queryByRole("heading", { name: /your goal/ })).not.toBeInTheDocument();
    expect(server.setGoal).not.toHaveBeenCalled();
  });

  it("celebrates a goal the moment it's reached", async () => {
    const { user, server } = await atProblem({ move: () => Promise.resolve(problem()) });
    server.assignment.mockResolvedValue(assignment({ goal: goalMet() }));
    await user.click(screen.getByRole("button", { name: "Get hint 1 of 3" }));
    expect(await screen.findByText("Goal reached")).toBeInTheDocument();
    expect(screen.getByText("+50 XP")).toBeInTheDocument();
    expect(screen.getByText("Goal reached: Solve at least one problem without hints. Plus 50 XP.")).toBeInTheDocument();
    expect(document.querySelectorAll(".animate-fall")).toHaveLength(90);
  });

  it("leaves a message behind when the gold star is clicked away", async () => {
    const { user, server } = await atProblem({ move: () => Promise.resolve(problem()) });
    server.assignment.mockResolvedValue(assignment({ goal: goalMet() }));
    await user.click(screen.getByRole("button", { name: "Get hint 1 of 3" }));
    await user.click(await screen.findByText("Goal reached"));
    expect(await screen.findByText("Goal reached: Solve at least one problem without hints. +50 XP")).toBeInTheDocument();
    expect(screen.queryByText("Goal reached")).not.toBeInTheDocument();
  });

  it("doesn't celebrate a goal that was already reached", async () => {
    const { user } = await atProblem({ assignment: () => Promise.resolve(assignment({ goal: goalMet() })) });
    await user.click(screen.getByRole("button", { name: "Get hint 1 of 3" }));
    await waitFor(() => {
      expect(box()).toBeEnabled();
    });
    expect(screen.queryByText("Goal reached")).not.toBeInTheDocument();
  });
});

describe("Confidence Checks", () => {
  const confidence: ConfidenceView = { start: { status: "open" }, end: { status: "locked" }, lastPosition: 1 };

  it("needs every question type rated, then saves and shows the XP", async () => {
    const server = stubApi({ assignment: () => Promise.resolve(assignment({ confidence })) });
    const { user } = renderApp();
    expect(await screen.findByRole("heading", { name: "How confident do you feel?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save my ratings" }));
    expect(await screen.findByText("Rate your confidence with Power rule.")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Somewhat confident" }));
    server.state.mockResolvedValue(appState({ progress: { xp: 5, calibration: { calibrated: 0, total: 0 } } }));
    server.assignment.mockResolvedValue(assignment({ confidence: { ...confidence, start: { status: "done", ratings: { power: 2 } } } }));
    await user.click(screen.getByRole("button", { name: "Save my ratings" }));

    expect(await screen.findByText("You'll rate these again at the end and see how your confidence compares with your work.")).toBeInTheDocument();
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", "/homework/a1/problems/p1");
    expect(server.rateConfidence).toHaveBeenCalledWith("a1", "start", { power: 2 });
    expect(screen.getByText("+5 XP")).toBeInTheDocument();
    expect(screen.getByText("Plus 5 XP.")).toBeInTheDocument();
    expect(screen.getByText("Somewhat confident")).toBeInTheDocument();
  });

  it("compares the closing ratings with the work", async () => {
    const results: ConfidenceResult[] = [{ skill: "power", label: "Power rule", start: 1, end: 3, evidenceText: "2 of 2 right", call: "calibrated", note: "Your confidence matched your work." }];
    const finished = assignment({
      problems: [problemSummary({ phase: "done" })],
      confidence: { ...confidence, start: { status: "done", ratings: { power: 1 } }, end: { status: "done", ratings: { power: 3 }, results } },
    });
    stubApi({ assignment: () => Promise.resolve(finished) });
    const { user } = renderApp("/homework/a1/confidence/end");
    expect(await screen.findByRole("heading", { name: "How your confidence compares with your work" })).toBeInTheDocument();
    const row = screen.getByRole("row", { name: /Power rule/ });
    expect(row).toHaveTextContent("Not confident");
    expect(row).toHaveTextContent("Very confident");
    expect(row).toHaveTextContent("2 of 2 right");
    await user.click(inMain().getByRole("link", { name: "Wrap up this homework" }));
    expect(await screen.findByRole("heading", { name: "Wrapping up Calc 3" })).toBeInTheDocument();
  });

  it("sends a closed Confidence Check back to the homework", async () => {
    stubApi({ assignment: () => Promise.resolve(assignment({ confidence: { ...confidence, start: { status: "skipped" } } })) });
    renderApp("/homework/a1/confidence/end");
    expect(await findBox()).toBeInTheDocument();
  });
});

describe("the wrap-up", () => {
  it("is the last line of the homework list, lit up once everything is done", async () => {
    stubApi({ assignment: () => Promise.resolve(assignment({ progress: { done: 1, total: 1 } })) });
    const { user } = renderApp();
    const row = await screen.findByRole("link", { name: /Wrap-up, everything is done/ });
    expect(row.closest("ol")?.lastElementChild).toContainElement(row);
    await user.click(row);
    expect(await screen.findByRole("heading", { name: "Wrapping up Calc 3" })).toBeInTheDocument();
    expect(document.querySelectorAll(".animate-fall")).toHaveLength(90);
  });

  it("throws no confetti for a look at the wrap-up halfway through", async () => {
    stubApi({ assignment: () => Promise.resolve(assignment({ progress: { done: 1, total: 4 } })) });
    renderApp("/homework/a1/wrap-up");
    expect(await screen.findByRole("heading", { name: "Wrapping up Calc 3" })).toBeInTheDocument();
    expect(document.querySelectorAll(".animate-fall")).toHaveLength(0);
  });

  const done: Replies = { assignment: () => Promise.resolve(assignment({ problems: [problemSummary({ phase: "done" })] })) };

  it("leads with XP, then the goal, confidence, and stats", async () => {
    stubApi(done);
    renderApp();
    expect(await screen.findByRole("heading", { name: "Wrapping up Calc 3" })).toBeInTheDocument();
    expect(screen.getByText("+120 XP")).toBeInTheDocument();
    expect(screen.getByText("Incomplete")).toBeInTheDocument();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(screen.getByText("Transfer Checks passed")).toBeInTheDocument();
    expect(screen.queryByText("Reviews right")).not.toBeInTheDocument();
  });

  it("lets the learner check off a goal they wrote before goals were presets only, and celebrates it", async () => {
    const own = ownGoal("Finish before dinner");
    const server = stubApi({ assignment: () => Promise.resolve(assignment({ goal: own, problems: [problemSummary({ phase: "done" })] })), summary: () => Promise.resolve(summary({ goal: own })) });
    const { user } = renderApp();
    const yes = await screen.findByRole("button", { name: "Yes, I reached it" });
    server.assignment.mockResolvedValue(assignment({ goal: { ...own, status: "met" }, problems: [problemSummary({ phase: "done" })] }));
    server.summary.mockResolvedValue(summary({ goal: { ...own, status: "met" } }));
    await user.click(yes);
    expect(server.checkOwnGoal).toHaveBeenCalledWith("a1", true);
    expect(await screen.findByText("Goal reached")).toBeInTheDocument();
    expect(await (await findInMain()).findByText("Reached")).toBeInTheDocument();
  });

  it("shows what a reflection earns, grades it part by part, and invites a revision", async () => {
    const server = stubApi(done);
    const { user } = renderApp();
    await user.click(await screen.findByRole("button", { name: "Send reflection" }));
    expect(await screen.findByText("Write a sentence or two first.")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "What a reflection earns" })).toHaveTextContent("Says what you'll do next time+2 XP");

    await user.type(screen.getByRole("textbox", { name: /what made the difference/i }), "Expanding first on problem 1 helped.");
    server.state.mockResolvedValue(appState({ progress: { xp: 4, calibration: { calibrated: 0, total: 0 } } }));
    server.summary.mockResolvedValue(
      summary({
        reflection: { text: "Expanding first on problem 1 helped.", graded: true, grade: { specific: true, cause: true, plan: false }, feedback: "What will you do next time?" },
        reflectionParts: [
          { part: "specific", xp: 2, earned: true },
          { part: "cause", xp: 2, earned: true },
          { part: "plan", xp: 2, earned: false },
        ],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Send reflection" }));

    expect(await screen.findByRole("button", { name: "Revise reflection" })).toBeInTheDocument();
    expect(server.reflect).toHaveBeenCalledWith("a1", "Expanding first on problem 1 helped.");
    const grade = screen.getByRole("list", { name: "How your reflection was graded" });
    expect(grade).toHaveTextContent("Points to something specific in this homework+2 XPearned");
    expect(grade).toHaveTextContent("Says what you'll do next time+2 XPnot earned");
    expect(screen.getByText("What will you do next time?")).toBeInTheDocument();
    expect(screen.getByText("Revise it to earn the parts you missed.")).toBeInTheDocument();
    expect(screen.getByText("+4 XP")).toBeInTheDocument();
  });
});

describe("settings", () => {
  it("confirms before restarting, then starts over", async () => {
    const { user, server } = await atProblem();
    server.reset.mockImplementation(() => {
      server.state.mockResolvedValue(appState({ assignments: [] }));
      return Promise.resolve({});
    });
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Restart session" }));
    expect(screen.getByText(/This clears all homework, XP, skills, and reviews/)).toBeInTheDocument();
    expect(server.reset).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Restart session" }));
    expect(await screen.findByRole("heading", { name: "Add your homework to start" })).toBeInTheDocument();
    expect(server.reset).toHaveBeenCalledOnce();
    expect(await screen.findByText("Session restarted.")).toBeInTheDocument();
  });

  it("refuses to restart mid-reply", async () => {
    const held = heldReply<ProblemView>();
    const { user, server } = await atProblem({ move: () => held.reply });
    await user.click(screen.getByRole("button", { name: "Get hint 1 of 3" }));
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Restart session" }));
    await user.click(screen.getByRole("button", { name: "Restart session" }));
    expect(await screen.findByText("Wait for the tutor to finish its reply, then restart.")).toBeInTheDocument();
    expect(server.reset).not.toHaveBeenCalled();
    held.finish(problem());
  });

  it("forgets a half-made restart when reopened", async () => {
    const { user } = await atProblem();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Restart session" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.queryByText(/This clears all homework/)).not.toBeInTheDocument();
  });

  it("explains why it won't just give the answer", async () => {
    const { user } = await atProblem();
    await user.click(screen.getByRole("button", { name: "Why won't it just tell me the answer?" }));
    expect(within(screen.getByRole("dialog")).getByText(/Bastani et al., 2025/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Got it" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("lists every way to earn XP from the server's table", async () => {
    stubApi();
    const { user } = renderApp();
    await user.click(await screen.findByRole("button", { name: "How XP works" }));
    const dialog = await screen.findByRole("dialog", { name: "How XP works" });
    expect(within(dialog).getByRole("heading", { name: "Solving" })).toBeInTheDocument();
    expect(within(dialog).getByText("Passing a Transfer Check, which has no hints").closest("li")).toHaveTextContent("+50 XP");
    expect(within(dialog).getByText(/A wrong answer never costs XP/)).toBeInTheDocument();
  });
});

describe("URLs", () => {
  it("opens a problem from its URL, as a refresh would", async () => {
    const server = stubApi();
    renderApp("/homework/a1/problems/p1");
    await findBox();
    expect(server.openProblem).toHaveBeenCalledOnce();
    expect(server.openProblem).toHaveBeenCalledWith("p1");
  });

  it("sends an unknown address home", async () => {
    stubApi();
    renderApp("/no/such/page");
    expect(await findBox()).toBeInTheDocument();
  });

  describe("when a screen can't load", () => {
    const list: Replies = { assignment: () => Promise.resolve(assignment({ problems: [problemSummary(), problemSummary({ id: "p2", position: 2 })] })) };

    it("says why and keeps the homework list, so the learner can move on", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      stubApi({ ...list, openProblem: (id) => (id === "p1" ? Promise.reject(new Error("Couldn't prepare this problem.")) : Promise.resolve(problem({ id }))) });
      const { user } = renderApp();
      expect(await screen.findByRole("heading", { name: "That didn't load" })).toBeInTheDocument();
      expect(screen.getByText("Couldn't prepare this problem.")).toBeInTheDocument();
      await user.click(screen.getByRole("link", { name: /^Problem 2/ }));
      expect(await findBox()).toBeInTheDocument();
    });

    it("tries a failed problem again on the next visit", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const server = stubApi({ ...list, openProblem: () => Promise.reject(new Error("Couldn't prepare this problem.")) });
      const { user } = renderApp();
      await screen.findByRole("heading", { name: "That didn't load" });
      server.openProblem.mockResolvedValue(problem({ id: "p2" }));
      await user.click(screen.getByRole("link", { name: /^Problem 2/ }));
      await findBox();
      server.openProblem.mockResolvedValue(problem());
      await user.click(screen.getByRole("link", { name: /^Problem 1/ }));
      await waitFor(() => {
        expect(server.openProblem.mock.calls.map(([id]) => id)).toEqual(["p1", "p2", "p1"]);
      });
      expect(await findBox()).toBeInTheDocument();
    });

    it("says why when the homework itself is gone", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      stubApi({ assignment: () => Promise.reject(new Error("Not found.")) });
      renderApp("/homework/gone");
      expect(await screen.findByText("Not found.")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Back to start" })).toHaveAttribute("href", "/");
    });
  });
});

describe("lesson notes", () => {
  it("stay closed until asked for, then teach the problem's question type", async () => {
    const { user, server } = await atProblem();
    expect(screen.queryByText("The big idea")).not.toBeInTheDocument();
    expect(server.lesson).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Show lesson notes" }));
    expect(await screen.findByText("The big idea")).toBeInTheDocument();
    expect(server.lesson).toHaveBeenCalledWith("a1", "power");
    expect(screen.getByText("A power of x has a derivative you can write down without a limit.")).toBeInTheDocument();
    expect(screen.getByText("Rules to know").nextElementSibling?.querySelector(".katex")).toBeInTheDocument();
    expect(screen.getByText("Teaching and context for each question type. No answers to your problems.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Hide lesson notes" }));
    expect(screen.queryByText("The big idea")).not.toBeInTheDocument();
  });

  it("open on the problem's own type, one type at a time, reading only the one that's open", async () => {
    const server = stubApi({
      assignment: () => Promise.resolve(assignment({ skills: [{ id: "limits", label: "Limits", percent: 0 }, { id: "power", label: "Power rule", percent: 20 }] })),
      lesson: (_, skill) => Promise.resolve(lessonView({ skill, sections: [{ part: "idea", lines: [`About ${skill}.`] }] })),
    });
    const { user } = renderApp();
    await findBox();
    await user.click(screen.getByRole("button", { name: "Show lesson notes" }));
    expect(await screen.findByText("About power.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Power rule" })).toHaveAttribute("aria-expanded", "true");
    expect(server.lesson).not.toHaveBeenCalledWith("a1", "limits");

    await user.click(screen.getByRole("button", { name: "Limits" }));
    expect(await screen.findByText("About limits.")).toBeInTheDocument();
    expect(screen.queryByText("About power.")).not.toBeInTheDocument();
  });

  it("offer another try when the notes can't be written", async () => {
    let calls = 0;
    stubApi({ lesson: () => (++calls === 1 ? Promise.reject(new Error("Couldn't write the notes for this question type. Try again.")) : Promise.resolve(lessonView())) });
    const { user } = renderApp();
    await findBox();
    await user.click(screen.getByRole("button", { name: "Show lesson notes" }));
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The big idea")).toBeInTheDocument();
  });

  it("are put away during a Transfer Check", async () => {
    const server = stubApi({ openProblem: () => Promise.resolve(problem({ kind: "check", phase: "transfer" })) });
    const { user } = renderApp();
    expect(await screen.findByText("New problem 1 of 3.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show lesson notes" }));
    expect(screen.getByText("Notes are put away during a Transfer Check, so it shows what you can do on your own.")).toBeInTheDocument();
    expect(server.lesson).not.toHaveBeenCalled();
  });
});
