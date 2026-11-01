// Local web server: serves the GUI and a small JSON API over the tutor. Binds to
// 127.0.0.1 only; nothing is reachable from other machines.

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";
import { APP_HOME, UPLOADS, WORKDIR } from "./config.ts";
import { createRunner, runnerStatuses } from "./runners/registry.ts";
import type { AgentRunner, RunnerId } from "./runners/types.ts";
import { Store } from "./store.ts";
import { Tutor, TutorError } from "./tutor/tutor.ts";

const PUBLIC = join(import.meta.dirname, "..", "public");
const MAX_BODY_BYTES = 15 * 1024 * 1024;
const UPLOAD_TYPES: Record<string, string> = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
const STATIC: Record<string, { file: string; type: string; ts?: boolean }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.ts", type: "text/javascript; charset=utf-8", ts: true },
  "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
};

const { values } = parseArgs({ options: { port: { type: "string", default: "4747" }, open: { type: "boolean", default: false } } });

mkdirSync(UPLOADS, { recursive: true });
const store = new Store(join(APP_HOME, "tutor.db"));
let runner: AgentRunner = await createRunner(await initialRunner());
const tutor = new Tutor(store, () => runner);
/** Problems with a model call in flight; a second click can't start a parallel turn. */
const busy = new Set<string>();

async function initialRunner(): Promise<RunnerId> {
  const saved = store.setting("runner") as RunnerId | undefined;
  if (saved) return saved;
  const installed = (await runnerStatuses()).find((s) => s.ok);
  return installed?.id ?? "claude";
}

type Handler = (body: Record<string, unknown>, params: string[]) => Promise<unknown>;

const routes: [string, RegExp, Handler][] = [
  ["GET", /^\/api\/state$/, async () => ({
    runner: runner.id,
    readsFiles: runner.readsFiles,
    runners: await runnerStatuses(),
    assignments: store.listAssignments(),
    progress: tutor.progress(),
    goals: tutor.goals(),
  })],
  ["POST", /^\/api\/reset$/, async () => {
    if (busy.size) throw new TutorError("Wait for the tutor to finish its reply, then restart.", 409);
    tutor.reset();
    return { ok: true };
  }],
  ["POST", /^\/api\/runner$/, async (body) => {
    const id = String(body.id) as RunnerId;
    runner = await createRunner(id);
    const status = await runner.available();
    if (!status.ok) throw new TutorError(`${id} isn't available: ${status.reason}`, 422);
    store.setSetting("runner", id);
    return { runner: runner.id, readsFiles: runner.readsFiles };
  }],
  ["POST", /^\/api\/assignments$/, async (body) => {
    const text = typeof body.text === "string" && body.text.trim() ? body.text.trim() : undefined;
    const files = body.file ? [await saveUpload(body.file as { name: string; data: string })] : undefined;
    if (!text && !files) throw new TutorError("Paste the problems or attach a file.", 400);
    if (files && !runner.readsFiles) throw new TutorError("This AI model can't read files. Paste the problem text instead.", 422);
    return { id: await tutor.createAssignment({ text, files }) };
  }],
  ["GET", /^\/api\/assignments\/([\w-]+)$/, async (_, [id]) => tutor.assignmentView(id)],
  ["POST", /^\/api\/assignments\/([\w-]+)\/goal$/, async (body, [id]) => {
    tutor.setGoal(id, { kind: typeof body.kind === "string" ? body.kind : undefined, text: typeof body.goal === "string" ? body.goal : undefined });
    return tutor.assignmentView(id);
  }],
  ["POST", /^\/api\/assignments\/([\w-]+)\/confidence$/, async (body, [id]) => {
    if (body.stage !== "start" && body.stage !== "end") throw new TutorError("Say which Confidence Check this is.", 400);
    return tutor.rateConfidence(id, body.stage, (body.ratings ?? {}) as Record<string, unknown>);
  }],
  ["POST", /^\/api\/assignments\/([\w-]+)\/goal-check$/, async (body, [id]) => tutor.checkOwnGoal(id, body.met === true)],
  ["POST", /^\/api\/assignments\/([\w-]+)\/reviews\/([\w-]+)\/start$/, (_, [id, skill]) => exclusive(`review:${id}:${skill}`, () => tutor.startReview(id, skill))],
  ["POST", /^\/api\/assignments\/([\w-]+)\/checks\/([\w-]+)\/start$/, (_, [id, skill]) => exclusive(`check:${id}:${skill}`, () => tutor.startCheck(id, skill))],
  ["GET", /^\/api\/assignments\/([\w-]+)\/summary$/, async (_, [id]) => tutor.summary(id)],
  ["POST", /^\/api\/assignments\/([\w-]+)\/reflection$/, async (body, [id]) => tutor.reflect(id, requireText(body.text))],
  ["POST", /^\/api\/problems\/([\w-]+)\/open$/, (_, [id]) => exclusive(id, () => tutor.open(id))],
  ["POST", /^\/api\/problems\/([\w-]+)\/attempt$/, (body, [id]) => exclusive(id, () => tutor.attempt(id, requireText(body.text), Number(body.confidence) || undefined))],
  ["POST", /^\/api\/problems\/([\w-]+)\/hint$/, (_, [id]) => exclusive(id, () => tutor.hint(id))],
  ["POST", /^\/api\/problems\/([\w-]+)\/reveal$/, (_, [id]) => exclusive(id, () => tutor.reveal(id))],
  ["POST", /^\/api\/problems\/([\w-]+)\/explain$/, (body, [id]) => exclusive(id, () => tutor.explain(id, requireText(body.text)))],
  ["POST", /^\/api\/problems\/([\w-]+)\/transfer$/, (body, [id]) => exclusive(id, () => tutor.transfer(id, requireText(body.text), Number(body.confidence) || undefined))],
  ["POST", /^\/api\/problems\/([\w-]+)\/skip-transfer$/, (_, [id]) => exclusive(id, async () => tutor.skipTransfer(id))],
  ["POST", /^\/api\/problems\/([\w-]+)\/discuss$/, (body, [id]) => exclusive(id, () => tutor.discuss(id, requireText(body.text)))],
  ["POST", /^\/api\/problems\/([\w-]+)\/skip-explanation$/, (_, [id]) => exclusive(id, async () => tutor.skipExplanation(id))],
  ["POST", /^\/api\/problems\/([\w-]+)\/finish-discussion$/, (_, [id]) => exclusive(id, async () => tutor.finishDiscussion(id))],
];

async function exclusive<T>(problemId: string, work: () => Promise<T>): Promise<T> {
  if (busy.has(problemId)) throw new TutorError("The tutor is still answering your last step.", 409);
  busy.add(problemId);
  try {
    return await work();
  } finally {
    busy.delete(problemId);
  }
}

function requireText(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new TutorError("Write something first.", 400);
  return text;
}

async function saveUpload(file: { name: string; data: string }): Promise<string> {
  const ext = extname(file.name).toLowerCase();
  if (!UPLOAD_TYPES[ext]) throw new TutorError("Upload a PDF or an image (PNG, JPEG, or WebP).", 415);
  const path = join(UPLOADS, `${randomUUID()}${ext}`);
  await writeFile(path, Buffer.from(file.data, "base64"));
  return path;
}

const jsCache = new Map<string, string>();

async function serveStatic(res: ServerResponse, entry: { file: string; type: string; ts?: boolean }): Promise<void> {
  const source = await readFile(join(PUBLIC, entry.file), "utf8");
  let body = source;
  if (entry.ts) {
    // The browser can't run TypeScript, so the same type stripping Node uses is applied here.
    body = jsCache.get(source) ?? stripTypeScriptTypes(source);
    jsCache.set(source, body);
  }
  res.writeHead(200, { "content-type": entry.type, "cache-control": "no-store" });
  res.end(body);
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new TutorError("That file is too large. Keep uploads under 10 MB.", 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(new TutorError("The request wasn't valid JSON.", 400));
      }
    });
    req.on("error", reject);
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    const entry = req.method === "GET" ? STATIC[url.pathname] : undefined;
    if (entry) return await serveStatic(res, entry);
    const route = routes.find(([method, pattern]) => method === req.method && pattern.test(url.pathname));
    if (!route) throw new TutorError("Not found.", 404);
    const params = url.pathname.match(route[1])!.slice(1);
    const result = await route[2](req.method === "POST" ? await readBody(req) : {}, params);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(result));
  } catch (err) {
    const status = err instanceof TutorError ? err.status : 500;
    if (status === 500) console.error(err);
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: (err as Error).message }));
  }
});

server.listen(Number(values.port), "127.0.0.1", () => {
  const url = `http://localhost:${values.port}`;
  console.log(`Proximity Tutor is running at ${url} using ${runner.id}. Press Ctrl+C to stop.`);
  console.log(`Learner data: ${APP_HOME} (AI tools run in ${WORKDIR})`);
  if (values.open) openBrowser(url);
});

function openBrowser(url: string): void {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}
