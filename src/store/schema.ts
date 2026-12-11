// The database schema, and how an existing learner's database is brought up to date.

import type { DatabaseSync } from "node:sqlite";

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
  ["skills", "lesson", "text"],
  ["assignments", "notice", "text"],
];

export function migrate(db: DatabaseSync): void {
  db.exec("pragma journal_mode = wal; pragma foreign_keys = on;");
  // Day-based review schedules were replaced by in-session review of question types.
  db.exec("drop table if exists reviews");
  db.exec(SCHEMA);
  for (const [table, column, definition] of ADDED_COLUMNS) {
    const columns = db.prepare(`pragma table_info(${table})`).all().map((c) => String(c.name));
    if (!columns.includes(column)) db.exec(`alter table ${table} add column ${column} ${definition}`);
  }
}
