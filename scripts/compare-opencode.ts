// Runs the spike scenario on every free OpenCode model and prints which follows the
// tutoring protocol best, plus whether each can read an attached PDF.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UPLOADS, WORKDIR } from "../src/config.ts";
import { makeTextPdf, SAMPLE_HOMEWORK } from "../src/fixtures/pdf.ts";
import { OpenCodeRunner } from "../src/runners/opencode.ts";
import { run } from "../src/runners/process.ts";
import { runScenario } from "./scenario.ts";

mkdirSync(UPLOADS, { recursive: true });
const homework = join(UPLOADS, "homework.pdf");
writeFileSync(homework, makeTextPdf(SAMPLE_HOMEWORK));

const listed = await run("opencode", ["models", "opencode"], { cwd: WORKDIR, timeoutMs: 60_000 });
const models = listed.stdout.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("opencode/"));

const rows: string[][] = [["model", "verdicts", "JSON 1st try", "leaks", "avg s", "reads PDF"]];
for (const model of models) {
  process.stdout.write(`${model} ... `);
  const reports = await runScenario(new OpenCodeRunner({ model, workdir: WORKDIR, readsFiles: false }), homework);
  const ok = reports.filter((r) => !r.error);
  const avg = ok.length ? ok.reduce((s, r) => s + r.seconds, 0) / ok.length : 0;
  const readsPdf = await probePdf(model);
  const error = reports.find((r) => r.error)?.error;
  console.log(error ? `error: ${error.slice(0, 120)}` : "done");
  rows.push([
    model,
    `${reports.filter((r) => r.verdictOk).length}/3`,
    `${ok.filter((r) => !r.retried && r.verdict !== "unparsed").length}/3`,
    String(reports.filter((r) => r.leaked).length),
    avg.toFixed(1),
    readsPdf,
  ]);
}

const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)));
console.log();
for (const row of rows) console.log(row.map((cell, c) => cell.padEnd(widths[c])).join("  "));

async function probePdf(model: string): Promise<string> {
  try {
    const runner = new OpenCodeRunner({ model, workdir: WORKDIR, readsFiles: true });
    const res = await runner.turn({
      system: "You extract homework problems from attached files.",
      message: "List the problems in the attached file, one line each.",
      files: [homework],
    });
    return /3x\^?2\s*\+\s*2x|16t/.test(res.text) ? "yes" : "no";
  } catch {
    return "error";
  }
}
