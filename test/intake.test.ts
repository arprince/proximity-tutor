import assert from "node:assert/strict";
import { test } from "node:test";
import { Store } from "../src/store.ts";
import { TutorError } from "../src/tutor/errors.ts";
import { Tutor } from "../src/tutor/tutor.ts";
import { FakeRunner, LIMIT, POWER, must, setup, solve } from "./fixtures.ts";

test("homework becomes stored problems, sorted into the question types the tutor named", async () => {
  const { store, tutor, assignmentId } = await setup();
  const a = must(store.assignment(assignmentId));
  assert.equal(a.title, "HW 2.1");
  assert.equal(a.notice, null);
  assert.deepEqual(a.problems.map((p) => p.skill), [LIMIT, POWER, POWER, LIMIT], "an unknown type falls back to the first");
  assert.deepEqual(tutor.skills(assignmentId), [
    { id: LIMIT, label: "Limit definition of the derivative", percent: 0 },
    { id: POWER, label: "Power rule", percent: 0 },
  ]);
});

test("a problem's own number is left off its statement, since the list numbers problems itself", async () => {
  const { problems } = await setup({
    looks_like_homework: true,
    note: null,
    title: "HW",
    skills: [{ id: "power", label: "Power rule" }],
    problems: [
      { statement: "1. Find \\(\\frac{d}{dx} x^5\\).", gradable: true, skill: "power" },
      { statement: " 12) Differentiate x^7.", gradable: true, skill: "power" },
      { statement: "3.5 meters of rope is cut in two. Find the derivative of x^2.", gradable: true, skill: "power" },
    ],
  });
  assert.deepEqual(problems.map((p) => p.statement), ["Find \\(\\frac{d}{dx} x^5\\).", "Differentiate x^7.", "3.5 meters of rope is cut in two. Find the derivative of x^2."]);
});

test("a question with no definite answer is kept, marked as not scored, and still discussed Socratically", async () => {
  const { store, tutor, runner, problems, assignmentId } = await setup({
    looks_like_homework: false,
    note: "It looks like a reading guide.",
    title: "Catcher in the Rye",
    skills: [],
    problems: [
      { statement: "What is your opinion of The Catcher in the Rye?", gradable: false, skill: "" },
      { statement: "In what year was it published?", gradable: true, skill: "facts" },
    ],
  });
  assert.equal(must(store.assignment(assignmentId)).notice, "This didn't look like homework (it looks like a reading guide), so these are the questions it asks.", "an unscored question isn't announced");
  const opinion = must(problems[0]);
  assert.deepEqual(problems.map((p) => p.kind), ["discussion", "homework"]);
  assert.deepEqual(tutor.skills(assignmentId).map((s) => s.id), ["problems"], "discussion questions aren't a skill");

  const plans = runner.calls.length;
  let view = await tutor.open(opinion.id);
  assert.equal(runner.calls.length, plans, "no private solution for a question without one answer");
  assert.equal(view.phase, "discuss");
  await assert.rejects(tutor.attempt(opinion.id, "It's good.", null), TutorError);
  await assert.rejects(tutor.hint(opinion.id), TutorError);

  runner.tutorReplies.push({ tutor_message: "What in the book makes you say that?" });
  view = await tutor.discuss(opinion.id, "Holden feels real to me.");
  assert.match(must(runner.calls.at(-1)).message, /no single correct answer/);
  assert.deepEqual(view.transcript.at(-1), { role: "tutor", text: "What in the book makes you say that?", tag: null });
  assert.equal(tutor.progress().xp, 0, "nothing is scored");
  assert.equal(view.outcome, "unscored");
  view = tutor.finishDiscussion(opinion.id);
  assert.equal(view.phase, "done");
  assert.equal(tutor.summary(assignmentId).discussions, 1);
  assert.equal(tutor.summary(assignmentId).problems, 1, "only scored problems count in the stats");
});

test("an upload with no questions at all is turned away with the reason", async () => {
  const store = new Store(":memory:");
  const runner = new FakeRunner();
  runner.extract = { looks_like_homework: false, note: "It looks like a photo of a cat.", title: "", skills: [], problems: [] };
  const tutor = new Tutor(store, () => runner);
  await assert.rejects(tutor.createAssignment({ text: "meow", files: [] }), /doesn't look like homework \(it looks like a photo of a cat\), and it has no questions/);
  assert.deepEqual(store.listAssignments(), []);
});

test("restarting the session clears homework, XP, reviews, and skills", async () => {
  const { store, tutor, runner, problemId, assignmentId } = await setup();
  await solve(tutor, runner, problemId);
  store.setSetting("runner", "opencode");
  tutor.reset();
  assert.deepEqual(store.listAssignments(), []);
  assert.equal(store.totalXp(), 0);
  assert.deepEqual(store.typeReviews(assignmentId), []);
  assert.equal(store.setting("runner"), "opencode", "the chosen AI tool is a preference, not progress");
});
