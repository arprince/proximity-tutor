import assert from "node:assert/strict";
import { test } from "node:test";
import { Store } from "../src/store.ts";
import type { TypeReviewRow } from "../src/store.ts";
import { must } from "./fixtures.ts";
import { DEFAULT_BKT } from "../src/tutor/bkt.ts";

test("an assignment keeps its problems in order with fresh tutoring state", () => {
  const store = new Store(":memory:");
  const id = store.createAssignment("Homework 2.1", [
    { statement: "Find f'(x) for f(x) = 3x^2 + 2x by the limit definition.", skill: "limit-definition", kind: "homework" },
    { statement: "Differentiate g(x) = 5x^4 - 7.", skill: "rules", kind: "homework" },
  ], null);
  const a = must(store.assignment(id));
  assert.equal(a.title, "Homework 2.1");
  assert.deepEqual(a.problems.map((p) => [p.position, p.skill]), [[1, "limit-definition"], [2, "rules"]]);
  assert.equal(must(a.problems[0]).state.phase, "attempt");
  assert.equal(must(a.problems[0]).plan, null);
  store.close();
});

test("problem updates, events, XP, mastery, and settings round-trip", () => {
  const store = new Store(":memory:");
  const p = must(must(store.assignment(store.createAssignment("HW", [{ statement: "s", skill: "rules", kind: "homework" }], null))).problems[0]);
  const plan = { final_answer: "20x^3", steps: [{ description: "power rule", result: "20x^3" }], misconceptions: [] };
  store.updateProblem(p.id, { plan, sessionId: "sess-1", state: { ...p.state, attempts: 1 } });
  const updated = must(store.problem(p.id));
  assert.deepEqual(updated.plan, plan);
  assert.equal(updated.sessionId, "sess-1");
  assert.equal(updated.state.attempts, 1);

  store.addEvent(p.id, { kind: "attempt", text: "20x^3", confidence: 3, verdict: "correct", call: "calibrated", misconception: null }, 25);
  store.addEvent(p.id, { kind: "hint", level: 1, gap: null });
  assert.deepEqual(store.events(p.id).map((e) => [e.kind, e.xp]), [["attempt", 25], ["hint", 0]]);
  assert.deepEqual(store.events(p.id)[0], { kind: "attempt", text: "20x^3", confidence: 3, verdict: "correct", call: "calibrated", misconception: null, id: 1, problemId: p.id, xp: 25, at: must(store.events(p.id)[0]).at }, "an event reads back as it was written");
  assert.equal(store.totalXp(), 25);

  assert.equal(store.mastery("rules"), DEFAULT_BKT.pInit);
  store.setMastery("rules", 0.6);
  assert.equal(store.mastery("rules"), 0.6);

  store.setSetting("runner", "claude");
  store.setSetting("runner", "opencode");
  assert.equal(store.setting("runner"), "opencode");
  store.close();
});

import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("a database from before the transfer and review features upgrades in place", () => {
  const dir = mkdtempSync(join(tmpdir(), "pt-store-"));
  const path = join(dir, "tutor.db");
  const old = new DatabaseSync(path);
  old.exec(`create table assignments (id text primary key, title text not null, created_at text not null);
    create table problems (id text primary key, assignment_id text not null, position integer not null, statement text not null,
      skill text not null, plan text, state text not null, session_id text, opened_at text);
    insert into assignments values ('a1', 'Old HW', '2026-10-20T00:00:00Z');
    insert into problems values ('p1', 'a1', 1, 'Differentiate x^3.', 'rules', null,
      '{"phase":"done","attempts":1,"hintLevel":0,"revealed":false,"explainTries":1,"solvedIndependently":true}', null, null);
    create table events (id integer primary key autoincrement, problem_id text not null, kind text not null, payload text not null, xp integer not null default 0, at text not null);
    insert into events (problem_id, kind, payload, xp, at) values
      ('p1', 'attempt', '{"text":"3x^2"}', 25, '2026-10-20T00:00:00Z'),
      ('p1', 'explanation', '{"text":"bring the power down","level":4}', 15, '2026-10-20T00:00:01Z'),
      ('p1', 'calibration', '{"text":"an old note"}', 0, '2026-10-20T00:00:02Z'),
      ('p1', 'something_new', '{}', 0, '2026-10-20T00:00:03Z');`);
  old.close();
  const store = new Store(path);
  const p = must(store.problem("p1"));
  assert.equal(p.kind, "homework");
  assert.equal(p.state.transferTries, 0, "missing state fields get defaults");
  assert.equal(p.state.solvedIndependently, true, "saved fields are kept");
  assert.equal(must(store.assignment("a1")).goal, null);
  const [attempt, explanation, ...rest] = store.events("p1");
  assert.deepEqual(attempt, { kind: "attempt", text: "3x^2", confidence: null, verdict: "partial", call: null, misconception: null, id: 1, problemId: "p1", xp: 25, at: "2026-10-20T00:00:00Z" }, "fields an old row lacks get defaults");
  assert.deepEqual(explanation && explanation.kind === "explanation" && explanation.grade, { engaged: true, error: null, level: 4 }, "an explanation from before the three-part grade keeps its level");
  assert.deepEqual(rest.map((e) => e.kind), ["calibration"], "a kind this version doesn't know is left out");
  store.close();
  rmSync(dir, { recursive: true });
});

test("question-type reviews, review problems, discussion questions, goals, reflections, and assignment XP", () => {
  const store = new Store(":memory:");
  const id = store.createAssignment("HW", [
    { statement: "Differentiate x^3.", skill: "rules", kind: "homework" },
    { statement: "What did you find hardest?", skill: "discussion", kind: "discussion" },
  ], "One question isn't scored.");
  const source = must(must(store.assignment(id)).problems[0]);
  const discussion = must(must(store.assignment(id)).problems[1]);
  assert.deepEqual([discussion.kind, discussion.state.phase], ["discussion", "discuss"]);
  assert.equal(must(store.assignment(id)).notice, "One question isn't scored.");
  assert.deepEqual(store.assignmentSkills(id).map((s) => s.id), ["rules"], "discussion questions aren't a skill");

  const row: TypeReviewRow = { assignmentId: id, skill: "rules", sourceProblemId: source.id, step: 0, waited: 1, activeProblemId: null, retired: false };
  store.saveTypeReview(row);
  const reviewId = store.createReviewProblem(source, { statement: "Differentiate x^5.", plan: { final_answer: "5x^4", steps: [], misconceptions: [] } });
  store.saveTypeReview({ ...row, activeProblemId: reviewId });
  assert.deepEqual(store.typeReviews(id), [{ ...row, activeProblemId: reviewId }]);
  assert.equal(must(store.problem(reviewId)).state.kind, "review");
  assert.deepEqual(store.reviewProblems(id, "rules").map((p) => p.id), [reviewId]);
  assert.deepEqual(must(store.assignment(id)).problems.map((p) => p.id), [source.id, discussion.id], "reviews are not listed as homework");

  store.setGoal(id, "Finish every problem", "finish");
  store.setGoalStatus(id, "met");
  assert.deepEqual(must(store.assignment(id)).goal, { text: "Finish every problem", kind: "finish", status: "met" });
  store.setReflection(id, "Expanding first helped.");
  store.addEvent(reviewId, { kind: "attempt", text: "5x^4", confidence: null, verdict: "correct", call: null, misconception: null }, 15);
  const review = { grade: { specific: true, cause: true, plan: false }, feedback: "What will you do next time?" };
  store.addAssignmentEvent(id, { kind: "reflection", text: "Expanding first helped.", review }, 5);
  assert.deepEqual(store.assignmentOwnEvents(id), [{ kind: "reflection", text: "Expanding first helped.", review }]);
  const a = must(store.assignment(id));
  assert.equal(a.reflection, "Expanding first helped.");
  assert.equal(store.assignmentXp(id), 20);
  assert.equal(store.totalXp(), 20);
  store.close();
});
