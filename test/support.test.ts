import assert from "node:assert/strict";
import { test } from "node:test";
import { makeTextPdf } from "../src/fixtures/pdf.ts";
import { must } from "./fixtures.ts";
import { extractJson } from "../src/runners/json.ts";
import { detect } from "../src/runners/process.ts";

test("a missing CLI is reported as not installed", async () => {
  const status = await detect("proximity-tutor-no-such-cli", process.cwd());
  assert.equal(status.ok, false);
  assert.match(status.reason ?? "", /not installed/);
});

test("extracts JSON from bare text, prose, and code fences", () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('Sure! {"a":1} Hope that helps.'), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(extractJson("no json here"), undefined);
  assert.equal(extractJson("{not json}"), undefined);
});

test("the PDF's cross-reference offsets point at its objects", () => {
  const pdf = makeTextPdf(["f(x) = 3x^2"]);
  assert.ok(pdf.startsWith("%PDF-1.4"));
  const startxref = Number(must(pdf.match(/startxref\n(\d+)/)?.[1]));
  assert.equal(pdf.slice(startxref, startxref + 4), "xref");
  const offsets = [...pdf.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  offsets.forEach((offset, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj`, offset), `object ${i + 1}`));
  assert.match(pdf, /\(f\\\(x\\\) = 3x\^2\) Tj/);
});
