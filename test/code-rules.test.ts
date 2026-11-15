// The project's rules on typing and the DOM, checked by reading the source. The compiler can't
// see these, and there's no linter: `any` and `!` compile fine under strict mode.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true, recursive: true })
    .filter((f) => f.isFile() && /\.tsx?$/.test(f.name))
    .map((f) => join(f.parentPath, f.name))
    .filter((path) => !path.includes("/components/ui/") && !path.endsWith("code-rules.test.ts"));
}

function offenders(files: string[], rule: RegExp): string[] {
  return files.flatMap((path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .flatMap((line, i) => (rule.test(line) && !line.trim().startsWith("//") ? [`${path.slice(ROOT.length + 1)}:${i + 1}: ${line.trim()}`] : [])),
  );
}

const typed = ["src", "scripts", "test", "web/src"].flatMap(sources);
const browser = sources("web/src").filter((path) => !path.includes("/test/") && !/\.test\.tsx?$/.test(path));

test("nothing opts out of the type checker", () => {
  assert.deepEqual(offenders(typed, /:\s*any\b|\bas any\b|<any>|\bas unknown as\b|@ts-ignore|@ts-expect-error|@ts-nocheck/), []);
});

// JSON.parse and Response.json() return `any`, which the rule above can't see. The server reads
// JSON only through parseJson, and the page only in its API client, both typed as unknown.
test("parsed JSON is unknown until it's read", () => {
  const app = ["src", "scripts", "web/src"].flatMap(sources).filter((path) => !/\.test\.tsx?$/.test(path));
  assert.deepEqual(offenders(app, /JSON\.parse\(|\.json\(\)/).map((hit) => hit.split(":")[0]), ["src/narrow.ts", "web/src/api/client.ts"]);
});

test("there are no non-null assertions", () => {
  assert.deepEqual(offenders(typed, /[\w)\]]!(\.|\[|\)|,|;|$)/), []);
});

test("components render from state instead of editing the page", () => {
  const rule = /\.(querySelector|querySelectorAll|getElementsBy\w+|insertAdjacentHTML|appendChild|replaceChildren|innerHTML|textContent\s*=|classList|setAttribute|addEventListener)\b|createElement\(/;
  assert.deepEqual(offenders(browser, rule), []);
});

test("server data lives in the query cache, and screens live in the URL", () => {
  assert.deepEqual(offenders(browser, /useSyncExternalStore|window\.location|history\.(push|replace)State/), []);
});

test("only MathText sets raw HTML, and only main.tsx looks up an element", () => {
  assert.deepEqual(offenders(browser, /dangerouslySetInnerHTML/).map((hit) => hit.split(":")[0]), ["web/src/components/math-text.tsx"]);
  assert.deepEqual(offenders(browser, /document\.\w+/).map((hit) => hit.split(":")[0]), ["web/src/main.tsx"]);
});

test("only the API client talks to the network", () => {
  assert.deepEqual(offenders(browser, /\bfetch\(/).map((hit) => hit.split(":")[0]), ["web/src/api/client.ts"]);
});
