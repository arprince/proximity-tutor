// The learner's data, in SQLite. Each method is one query; the records it returns and the
// schema behind them live in store/.

import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { nullable, toAssignmentEvent, toEvent, toLesson, toProblem, toTypeReview } from "./store/records.ts";
import type { AssignmentEvent, AssignmentRecord, GoalKind, GoalStatus, NewProblem, Plan, Problem, ProblemEvent, Skill, TutorEventRow, Twin, TypeReviewRow } from "./store/records.ts";
import { migrate } from "./store/schema.ts";
import { DEFAULT_BKT } from "./tutor/bkt.ts";
import { readGoalKind } from "./tutor/goals.ts";
import { storedLesson } from "./tutor/lesson.ts";
import type { Lesson } from "./tutor/lesson.ts";
import { initialState } from "./tutor/policy.ts";
import type { ProblemKind, ProblemState } from "./tutor/policy.ts";

export type * from "./store/records.ts";

export class Store {
  #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    migrate(this.#db);
  }

  close(): void {
    this.#db.close();
  }

  createAssignment(title: string, problems: readonly NewProblem[], notice: string | null): string {
    const id = randomUUID();
    const insertProblem = this.#db.prepare(
      "insert into problems (id, assignment_id, position, kind, statement, skill, state) values (?, ?, ?, ?, ?, ?, ?)",
    );
    this.#transaction(() => {
      this.#db.prepare("insert into assignments (id, title, created_at, notice) values (?, ?, ?, ?)").run(id, title, now(), notice);
      problems.forEach((p, i) => {
        insertProblem.run(randomUUID(), id, i + 1, p.kind, p.statement, p.skill, JSON.stringify(initialState(p.kind)));
      });
    });
    return id;
  }

  /** A review problem belongs to its source's assignment and question type but isn't listed as homework. */
  createReviewProblem(source: Problem, twin: Twin): string {
    return this.#insertVariant(source, twin, "review", null);
  }

  /** A Transfer Check for a question type; its current variant lives in `twin`, replaced after each miss. */
  createCheckProblem(source: Problem, twin: Twin): string {
    return this.#insertVariant(source, twin, "check", JSON.stringify(twin));
  }

  #insertVariant(source: Problem, twin: Twin, kind: ProblemKind, storedTwin: string | null): string {
    const id = randomUUID();
    this.#db.prepare(
      "insert into problems (id, assignment_id, position, kind, statement, skill, plan, state, twin, source_problem_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, source.assignmentId, source.position, kind, twin.statement, source.skill, JSON.stringify(twin.plan), JSON.stringify(initialState(kind)), storedTwin, source.id);
    return id;
  }

  /** Transfer Check problems for a homework, oldest first. */
  checkProblems(assignmentId: string): Problem[] {
    return this.#db.prepare("select * from problems where assignment_id = ? and kind = 'check' order by rowid").all(assignmentId).map(toProblem);
  }

  listAssignments(): Pick<AssignmentRecord, "id" | "title">[] {
    return this.#db.prepare("select id, title from assignments order by created_at desc").all()
      .map((r) => ({ id: String(r.id), title: String(r.title) }));
  }

  assignment(id: string): AssignmentRecord | null {
    const row = this.#db.prepare("select id, title, goal, goal_kind, goal_status, reflection, notice from assignments where id = ?").get(id);
    if (!row) return null;
    const problems = this.#db.prepare("select * from problems where assignment_id = ? and kind in ('homework', 'discussion') order by position").all(id).map(toProblem);
    const goal = nullable(row.goal);
    return {
      id: String(row.id),
      title: String(row.title),
      // An open goal is stored with no status.
      goal: goal === null ? null : { text: goal, kind: readGoalKind(goal, row.goal_kind), status: row.goal_status === "met" || row.goal_status === "not_met" ? row.goal_status : "open" },
      reflection: nullable(row.reflection),
      notice: nullable(row.notice),
      problems,
    };
  }

  setGoal(assignmentId: string, goal: string, kind: GoalKind): void {
    this.#db.prepare("update assignments set goal = ?, goal_kind = ?, goal_status = null where id = ?").run(goal, kind, assignmentId);
  }

  setGoalStatus(assignmentId: string, status: Exclude<GoalStatus, "open">): void {
    this.#db.prepare("update assignments set goal_status = ? where id = ?").run(status, assignmentId);
  }

  setReflection(assignmentId: string, reflection: string): void {
    this.#db.prepare("update assignments set reflection = ? where id = ?").run(reflection, assignmentId);
  }

  problem(id: string): Problem | null {
    const row = this.#db.prepare("select * from problems where id = ?").get(id);
    return row ? toProblem(row) : null;
  }

  updateProblem(id: string, fields: { plan?: Plan; state?: ProblemState; sessionId?: string; openedAt?: string; twin?: Twin | null }): void {
    const sets: string[] = [];
    const values: (string | null)[] = [];
    if (fields.plan !== undefined) { sets.push("plan = ?"); values.push(JSON.stringify(fields.plan)); }
    if (fields.state !== undefined) { sets.push("state = ?"); values.push(JSON.stringify(fields.state)); }
    if (fields.sessionId !== undefined) { sets.push("session_id = ?"); values.push(fields.sessionId); }
    if (fields.openedAt !== undefined) { sets.push("opened_at = ?"); values.push(fields.openedAt); }
    if (fields.twin !== undefined) { sets.push("twin = ?"); values.push(fields.twin && JSON.stringify(fields.twin)); }
    if (!sets.length) return;
    this.#db.prepare(`update problems set ${sets.join(", ")} where id = ?`).run(...values, id);
  }

  /** The kind is a column; `toEvent` reads the rest back from the payload. */
  addEvent(problemId: string, event: ProblemEvent, xp = 0): void {
    const { kind, ...payload } = event;
    this.#db.prepare("insert into events (problem_id, kind, payload, xp, at) values (?, ?, ?, ?, ?)")
      .run(problemId, kind, JSON.stringify(payload), xp, now());
  }

  events(problemId: string): TutorEventRow[] {
    return this.#db.prepare("select * from events where problem_id = ? order by id").all(problemId).flatMap(toEvent);
  }

  /** Every event for an assignment's problems, reviews included. */
  assignmentEvents(assignmentId: string): TutorEventRow[] {
    return this.#db.prepare("select e.* from events e join problems p on p.id = e.problem_id where p.assignment_id = ? order by e.id")
      .all(assignmentId).flatMap(toEvent);
  }

  allEvents(): TutorEventRow[] {
    return this.#db.prepare("select * from events order by id").all().flatMap(toEvent);
  }

  /** XP for actions about a whole assignment, such as a reflection. */
  addAssignmentEvent(assignmentId: string, event: AssignmentEvent, xp = 0): void {
    const { kind, ...payload } = event;
    this.#db.prepare("insert into assignment_events (assignment_id, kind, payload, xp, at) values (?, ?, ?, ?, ?)")
      .run(assignmentId, kind, JSON.stringify(payload), xp, now());
  }

  /** Events about a whole assignment (goal, reflection, confidence checks), oldest first. */
  assignmentOwnEvents(assignmentId: string): AssignmentEvent[] {
    return this.#db.prepare("select kind, payload from assignment_events where assignment_id = ? order by id").all(assignmentId).flatMap(toAssignmentEvent);
  }

  assignmentXp(assignmentId: string): number {
    const problems = this.#db.prepare("select coalesce(sum(e.xp), 0) as xp from events e join problems p on p.id = e.problem_id where p.assignment_id = ?").get(assignmentId);
    const own = this.#db.prepare("select coalesce(sum(xp), 0) as xp from assignment_events where assignment_id = ?").get(assignmentId);
    return Number(problems?.xp ?? 0) + Number(own?.xp ?? 0);
  }

  totalXp(): number {
    const row = this.#db.prepare("select (select coalesce(sum(xp), 0) from events) + (select coalesce(sum(xp), 0) from assignment_events) as total").get();
    return Number(row?.total ?? 0);
  }

  saveTypeReview(r: TypeReviewRow): void {
    this.#db.prepare(
      `insert into type_reviews (assignment_id, skill, source_problem_id, step, waited, active_problem_id, retired) values (?, ?, ?, ?, ?, ?, ?)
       on conflict(assignment_id, skill) do update set source_problem_id = excluded.source_problem_id, step = excluded.step,
         waited = excluded.waited, active_problem_id = excluded.active_problem_id, retired = excluded.retired`,
    ).run(r.assignmentId, r.skill, r.sourceProblemId, r.step, r.waited, r.activeProblemId, r.retired ? 1 : 0);
  }

  typeReview(assignmentId: string, skill: string): TypeReviewRow | null {
    const row = this.#db.prepare("select * from type_reviews where assignment_id = ? and skill = ?").get(assignmentId, skill);
    return row ? toTypeReview(row) : null;
  }

  /** In the order the types were first finished. */
  typeReviews(assignmentId: string): TypeReviewRow[] {
    return this.#db.prepare("select * from type_reviews where assignment_id = ? order by rowid").all(assignmentId).map(toTypeReview);
  }

  /** Review problems of one question type in a homework, oldest first. */
  reviewProblems(assignmentId: string, skill: string): Problem[] {
    return this.#db.prepare("select * from problems where assignment_id = ? and skill = ? and kind = 'review' order by rowid").all(assignmentId, skill).map(toProblem);
  }

  mastery(skill: string): number {
    const row = this.#db.prepare("select p_known from mastery where skill = ?").get(skill);
    return row ? Number(row.p_known) : DEFAULT_BKT.pInit;
  }

  setMastery(skill: string, pKnown: number): void {
    this.#db.prepare("insert into mastery (skill, p_known, updated_at) values (?, ?, ?) on conflict(skill) do update set p_known = excluded.p_known, updated_at = excluded.updated_at")
      .run(skill, pKnown, now());
  }

  /** Adds newly named skills; a skill seen in an earlier homework keeps its id and mastery. */
  upsertSkills(skills: readonly Skill[]): void {
    const insert = this.#db.prepare("insert into skills (id, label) values (?, ?) on conflict(id) do nothing");
    for (const s of skills) insert.run(s.id, s.label);
  }

  skillLabel(id: string): string {
    const row = this.#db.prepare("select label from skills where id = ?").get(id);
    if (row) return String(row.label);
    const words = id.replace(/-/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  /** A question type's lesson notes, or null until the tutor writes them under the current outline. */
  lesson(skill: string): Lesson | null {
    return toLesson(this.#db.prepare("select lesson from skills where id = ?").get(skill));
  }

  setLesson(skill: string, label: string, lesson: Lesson): void {
    this.#db.prepare("insert into skills (id, label, lesson) values (?, ?, ?) on conflict(id) do update set lesson = excluded.lesson")
      .run(skill, label, storedLesson(lesson));
  }

  /** The skills an assignment's scored problems practice, in the order they first appear. */
  assignmentSkills(assignmentId: string): Skill[] {
    const ids = this.#db.prepare("select skill from problems where assignment_id = ? and kind = 'homework' order by position").all(assignmentId).map((r) => String(r.skill));
    return [...new Set(ids)].map((id) => ({ id, label: this.skillLabel(id) }));
  }

  /** Clears every homework, event, review, skill, and mastery estimate, keeping only preferences like the chosen AI tool. */
  reset(): void {
    this.#transaction(() => {
      for (const table of ["events", "assignment_events", "type_reviews", "problems", "assignments", "mastery", "skills"]) this.#db.exec(`delete from ${table}`);
    });
  }

  setting(key: string): string | null {
    const row = this.#db.prepare("select value from settings where key = ?").get(key);
    return row ? String(row.value) : null;
  }

  setSetting(key: string, value: string): void {
    this.#db.prepare("insert into settings (key, value) values (?, ?) on conflict(key) do update set value = excluded.value").run(key, value);
  }

  #transaction(work: () => void): void {
    this.#db.exec("begin");
    try {
      work();
      this.#db.exec("commit");
    } catch (err) {
      this.#db.exec("rollback");
      throw err;
    }
  }
}

function now(): string {
  return new Date().toISOString();
}
