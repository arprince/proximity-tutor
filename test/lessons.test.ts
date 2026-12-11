import assert from "node:assert/strict";
import { test } from "node:test";
import { readLesson, readStoredLesson, storedLesson } from "../src/tutor/lesson.ts";
import * as moves from "../src/tutor/moves.ts";
import { LESSON, setup } from "./fixtures.ts";

test("lesson notes are written once per question type, shared while in flight, and kept", async () => {
  const { tutor, runner, assignmentId } = await setup();
  const [first, second] = await Promise.all([tutor.lesson(assignmentId, "power-rule"), tutor.lesson(assignmentId, "power-rule")]);
  await tutor.lesson(assignmentId, "power-rule");
  assert.equal(runner.calls.filter((c) => c.schema === moves.LESSON_SCHEMA).length, 1);
  assert.deepEqual(first, second);
  assert.equal(first.label, "Power rule");
  assert.deepEqual(first.sections.map((s) => s.part), ["idea", "spot", "rules", "pitfalls"], "an empty part is left out");
});

test("the notes are asked to teach only, and see just their own type's problems", async () => {
  const { tutor, runner, assignmentId } = await setup();
  await tutor.lesson(assignmentId, "power-rule");
  const req = runner.calls.find((c) => c.schema === moves.LESSON_SCHEMA);
  assert.ok(req);
  assert.match(req.system, /never solve/);
  assert.match(req.message, /No worked examples, sample problems, or answers, and no step-by-step method/);
  assert.match(req.message, /a check the student can run on their own work, never the right result/);
  assert.match(req.message, /Differentiate x\^5\./);
  assert.doesNotMatch(req.message, /3x\^2 \+ 2x/, "another type's problem isn't sent");
});

test("a line stating a result from this homework's private solutions is left out once that solution exists", async () => {
  const { tutor, problems, assignmentId } = await setup();
  const power = problems.filter((p) => p.skill === "power-rule");
  const before = await tutor.lesson(assignmentId, "power-rule");
  assert.ok(before.sections.some((s) => s.lines.includes("The answer is 6x + 2.")), "no plan yet, nothing to guard");

  for (const p of power) await tutor.open(p.id);
  const after = await tutor.lesson(assignmentId, "power-rule");
  const rules = after.sections.find((s) => s.part === "rules");
  assert.deepEqual(rules?.lines, ["\\(\\frac{d}{dx}x^n = nx^{n-1}\\)"]);
});

test("notes that can't be read aren't kept, so the next ask tries again", async () => {
  const { tutor, runner, assignmentId } = await setup();
  runner.lesson = { builds: [], idea: [], spot: [], rules: [], pitfalls: [], transfer: [] };
  await assert.rejects(tutor.lesson(assignmentId, "power-rule"), /Couldn't write the notes/);
  runner.lesson = { builds: [], idea: ["Powers come down."], spot: [], rules: [], pitfalls: [], transfer: [] };
  const view = await tutor.lesson(assignmentId, "power-rule");
  assert.deepEqual(view.sections, [{ part: "idea", lines: ["Powers come down."] }]);
});

test("notes kept under an older outline are written again", () => {
  const lesson = readLesson(LESSON);
  assert.ok(lesson);
  assert.deepEqual(readStoredLesson(JSON.parse(storedLesson(lesson))), lesson);
  assert.equal(readStoredLesson({ idea: ["Powers come down."], connects: [] }), null, "the first outline had no version");
});

test("there are notes only for this homework's question types", async () => {
  const { tutor, assignmentId } = await setup();
  await assert.rejects(tutor.lesson(assignmentId, "chain-rule"), /no problems of that type/);
});
