import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_BKT } from "./tutor/bkt.ts";
import { initialState } from "./tutor/policy.ts";
import type { ProblemKind, ProblemState } from "./tutor/policy.ts";

/** The tutor's private worked solution. Used to ground replies and guard leaks; never sent to the browser. */
export interface Plan {
  final_answer: string;
  steps: { description: string; result: string }[];
  misconceptions: string[];
}

/** A fresh variant of a problem, with its own private plan, for an unassisted check. */
export interface Twin {
  statement: string;
  plan: Plan;
}

export interface Problem {
  id: string;
  assignmentId: string;
  position: number;
  kind: ProblemKind;
  statement: string;
  /** A skill id from the skills table, named by the tutor when it read the homework. */
  skill: string;
  plan: Plan | null;
  state: ProblemState;
  sessionId: string | null;
  openedAt: string | null;
  /** The current transfer variant, while the transfer check is open. */
  twin: Twin | null;
  /** For a review problem: the homework problem it reviews. */
  sourceProblemId: string | null;
}

export type GoalStatus = "met" | "not_met";

export interface AssignmentRecord {
  id: string;
  title: string;
  goal: string | null;
  /** A preset goal's id, or "custom" for one the learner wrote; null on goals saved before presets were tracked. */
  goalKind: string | null;
  goalStatus: GoalStatus | null;
  reflection: string | null;
  /** Set when the upload didn't look like homework: what the tutor made of it. */
  notice: string | null;
  /** Homework and discussion problems in order; reviews and Transfer Checks are kept apart. */
  problems: Problem[];
}

export interface TutorEventRow {
  id: number;
  problemId: string;
  kind: string;
  payload: Record<string, unknown>;
  xp: number;
  at: string;
}

/** One question type's spaced review within a homework. */
export interface TypeReviewRow {
  assignmentId: string;
  skill: string;
  /** The most recently finished problem of this type, which the review varies. */
  sourceProblemId: string;
  /** Reviews of this type that went well, which sets the gap before the next one. */
  step: number;
  /** Problems of other types finished since this type was last practiced. */
  waited: number;
  activeProblemId: string | null;
  /** No more reviews: its last one came after the homework was finished. */
  retired: boolean;
}

const SCHEMA = `
create table if not exists assignments (
  id text primary key,
  title text not null,
  created_at text not null
);
create table if not exists problems (
  id text primary key,
  assignment_id text not null references assignments(id),
  position integer not null,
  statement text not null,
  skill text not null,
  plan text,
  state text not null,
  session_id text,
  opened_at text
);
create table if not exists events (
  id integer primary key autoincrement,
  problem_id text not null references problems(id),
  kind text not null,
  payload text not null,
  xp integer not null default 0,
  at text not null
);
create table if not exists assignment_events (
  id integer primary key autoincrement,
  assignment_id text not null references assignments(id),
  kind text not null,
  payload text not null,
  xp integer not null default 0,
  at text not null
);
create table if not exists type_reviews (
  assignment_id text not null references assignments(id),
  skill text not null,
  source_problem_id text not null references problems(id),
  step integer not null default 0,
  waited integer not null default 0,
  active_problem_id text references problems(id),
  retired integer not null default 0,
  primary key (assignment_id, skill)
);
create table if not exists skills (
  id text primary key,
  label text not null
);
create table if not exists mastery (
  skill text primary key,
  p_known real not null,
  updated_at text not null
);
create table if not exists settings (
  key text primary key,
  value text not null
);`;

/** Columns added after the first release; added in place so existing learner data carries over. */
const ADDED_COLUMNS: [table: string, column: string, definition: string][] = [
  ["problems", "kind", "text not null default 'homework'"],
  ["problems", "twin", "text"],
  ["problems", "source_problem_id", "text"],
  ["assignments", "goal", "text"],
  ["assignments", "reflection", "text"],
  ["assignments", "goal_kind", "text"],
  ["assignments", "goal_status", "text"],
  ["assignments", "notice", "text"],
];

export class Store {
  #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec("pragma journal_mode = wal; pragma foreign_keys = on;");
    // Day-based review schedules were replaced by in-session review of question types.
    this.#db.exec("drop table if exists reviews");
    this.#db.exec(SCHEMA);
    for (const [table, column, definition] of ADDED_COLUMNS) {
      const columns = this.#db.prepare(`pragma table_info(${table})`).all().map((c) => String(c.name));
      if (!columns.includes(column)) this.#db.exec(`alter table ${table} add column ${column} ${definition}`);
    }
  }

  close(): void {
    this.#db.close();
  }

  createAssignment(title: string, problems: { statement: string; skill: string; kind?: ProblemKind }[], notice: string | null = null): string {
    const id = randomUUID();
    const insertProblem = this.#db.prepare(
      "insert into problems (id, assignment_id, position, kind, statement, skill, state) values (?, ?, ?, ?, ?, ?, ?)",
    );
    this.#transaction(() => {
      this.#db.prepare("insert into assignments (id, title, created_at, notice) values (?, ?, ?, ?)").run(id, title, now(), notice);
      problems.forEach((p, i) => {
        const kind = p.kind ?? "homework";
        insertProblem.run(randomUUID(), id, i + 1, kind, p.statement, p.skill, JSON.stringify(initialState(kind)));
      });
    });
    return id;
  }

  /** A review problem belongs to its source's assignment and question type but isn't listed as homework. */
  createReviewProblem(source: Problem, twin: Twin): string {
    const id = randomUUID();
    this.#db.prepare(
      "insert into problems (id, assignment_id, position, kind, statement, skill, plan, state, source_problem_id) values (?, ?, ?, 'review', ?, ?, ?, ?, ?)",
    ).run(id, source.assignmentId, source.position, twin.statement, source.skill, JSON.stringify(twin.plan), JSON.stringify(initialState("review")), source.id);
    return id;
  }

  /** A Transfer Check for a question type; its current variant lives in `twin`, replaced after each miss. */
  createCheckProblem(source: Problem, twin: Twin): string {
    const id = randomUUID();
    this.#db.prepare(
      "insert into problems (id, assignment_id, position, kind, statement, skill, plan, state, twin, source_problem_id) values (?, ?, ?, 'check', ?, ?, ?, ?, ?, ?)",
    ).run(id, source.assignmentId, source.position, twin.statement, source.skill, JSON.stringify(twin.plan), JSON.stringify(initialState("check")), JSON.stringify(twin), source.id);
    return id;
  }

  /** Transfer Check problems for a homework, oldest first. */
  checkProblems(assignmentId: string): Problem[] {
    return this.#db.prepare("select * from problems where assignment_id = ? and kind = 'check' order by rowid").all(assignmentId).map(toProblem);
  }

  listAssignments(): { id: string; title: string; createdAt: string }[] {
    return this.#db.prepare("select id, title, created_at from assignments order by created_at desc").all()
      .map((r) => ({ id: String(r.id), title: String(r.title), createdAt: String(r.created_at) }));
  }

  assignment(id: string): AssignmentRecord | undefined {
    const row = this.#db.prepare("select id, title, goal, goal_kind, goal_status, reflection, notice from assignments where id = ?").get(id);
    if (!row) return undefined;
    const problems = this.#db.prepare("select * from problems where assignment_id = ? and kind in ('homework', 'discussion') order by position").all(id).map(toProblem);
    return {
      id: String(row.id),
      title: String(row.title),
      goal: nullable(row.goal),
      goalKind: nullable(row.goal_kind),
      goalStatus: nullable(row.goal_status) as GoalStatus | null,
      reflection: nullable(row.reflection),
      notice: nullable(row.notice),
      problems,
    };
  }

  setGoal(assignmentId: string, goal: string, kind: string): void {
    this.#db.prepare("update assignments set goal = ?, goal_kind = ?, goal_status = null where id = ?").run(goal, kind, assignmentId);
  }

  setGoalStatus(assignmentId: string, status: GoalStatus): void {
    this.#db.prepare("update assignments set goal_status = ? where id = ?").run(status, assignmentId);
  }

  setReflection(assignmentId: string, reflection: string): void {
    this.#db.prepare("update assignments set reflection = ? where id = ?").run(reflection, assignmentId);
  }

  problem(id: string): Problem | undefined {
    const row = this.#db.prepare("select * from problems where id = ?").get(id);
    return row ? toProblem(row) : undefined;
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

  addEvent(problemId: string, kind: string, payload: Record<string, unknown>, xp = 0): void {
    this.#db.prepare("insert into events (problem_id, kind, payload, xp, at) values (?, ?, ?, ?, ?)")
      .run(problemId, kind, JSON.stringify(payload), xp, now());
  }

  events(problemId: string): TutorEventRow[] {
    return this.#db.prepare("select * from events where problem_id = ? order by id").all(problemId).map(toEvent);
  }

  /** Every event for an assignment's problems, reviews included. */
  assignmentEvents(assignmentId: string): TutorEventRow[] {
    return this.#db.prepare("select e.* from events e join problems p on p.id = e.problem_id where p.assignment_id = ? order by e.id")
      .all(assignmentId).map(toEvent);
  }

  allEvents(): TutorEventRow[] {
    return this.#db.prepare("select * from events order by id").all().map(toEvent);
  }

  /** XP for actions about a whole assignment, such as a reflection. */
  addAssignmentEvent(assignmentId: string, kind: string, payload: Record<string, unknown>, xp = 0): void {
    this.#db.prepare("insert into assignment_events (assignment_id, kind, payload, xp, at) values (?, ?, ?, ?, ?)")
      .run(assignmentId, kind, JSON.stringify(payload), xp, now());
  }

  /** Events about a whole assignment (goal, reflection, confidence checks), oldest first. */
  assignmentOwnEvents(assignmentId: string): { kind: string; payload: Record<string, unknown>; xp: number; at: string }[] {
    return this.#db.prepare("select kind, payload, xp, at from assignment_events where assignment_id = ? order by id").all(assignmentId)
      .map((r) => ({ kind: String(r.kind), payload: JSON.parse(String(r.payload)), xp: Number(r.xp), at: String(r.at) }));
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

  typeReview(assignmentId: string, skill: string): TypeReviewRow | undefined {
    const row = this.#db.prepare("select * from type_reviews where assignment_id = ? and skill = ?").get(assignmentId, skill);
    return row ? toTypeReview(row) : undefined;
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
  upsertSkills(skills: { id: string; label: string }[]): void {
    const insert = this.#db.prepare("insert into skills (id, label) values (?, ?) on conflict(id) do nothing");
    for (const s of skills) insert.run(s.id, s.label);
  }

  skillLabel(id: string): string {
    const row = this.#db.prepare("select label from skills where id = ?").get(id);
    if (row) return String(row.label);
    const words = id.replace(/-/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  /** The skills an assignment's scored problems practice, in the order they first appear. */
  assignmentSkills(assignmentId: string): { id: string; label: string }[] {
    const ids = this.#db.prepare("select skill from problems where assignment_id = ? and kind = 'homework' order by position").all(assignmentId).map((r) => String(r.skill));
    return [...new Set(ids)].map((id) => ({ id, label: this.skillLabel(id) }));
  }

  /** Clears every homework, event, review, skill, and mastery estimate, keeping only preferences like the chosen AI tool. */
  reset(): void {
    this.#transaction(() => {
      for (const table of ["events", "assignment_events", "type_reviews", "problems", "assignments", "mastery", "skills"]) this.#db.exec(`delete from ${table}`);
    });
  }

  setting(key: string): string | undefined {
    const row = this.#db.prepare("select value from settings where key = ?").get(key);
    return row ? String(row.value) : undefined;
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

function nullable(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function toProblem(r: Record<string, unknown>): Problem {
  const kind = (r.kind ?? "homework") as ProblemKind;
  return {
    id: String(r.id),
    assignmentId: String(r.assignment_id),
    position: Number(r.position),
    kind,
    statement: String(r.statement),
    skill: String(r.skill),
    plan: r.plan ? JSON.parse(String(r.plan)) : null,
    // States saved before a field existed get that field's default.
    state: { ...initialState(kind), ...JSON.parse(String(r.state)) },
    sessionId: nullable(r.session_id),
    openedAt: nullable(r.opened_at),
    twin: r.twin ? JSON.parse(String(r.twin)) : null,
    sourceProblemId: nullable(r.source_problem_id),
  };
}

function toEvent(r: Record<string, unknown>): TutorEventRow {
  return {
    id: Number(r.id),
    problemId: String(r.problem_id),
    kind: String(r.kind),
    payload: JSON.parse(String(r.payload)),
    xp: Number(r.xp),
    at: String(r.at),
  };
}

function toTypeReview(r: Record<string, unknown>): TypeReviewRow {
  return {
    assignmentId: String(r.assignment_id),
    skill: String(r.skill),
    sourceProblemId: String(r.source_problem_id),
    step: Number(r.step),
    waited: Number(r.waited),
    activeProblemId: nullable(r.active_problem_id),
    retired: Boolean(r.retired),
  };
}
