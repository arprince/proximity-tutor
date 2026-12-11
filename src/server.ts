// Local web server: serves the GUI and a small JSON API over the tutor. Binds to
// 127.0.0.1, so nothing is reachable from other machines (Docker publishes it on 127.0.0.1 too).

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";
import { APP_HOME, UPLOADS, WORKDIR } from "./config.ts";
import { isRecord, oneOf, parseJson } from "./narrow.ts";
import { createRunner, RUNNER_LABELS, runnerStatuses } from "./runners/registry.ts";
import { readRunnerId } from "./runners/types.ts";
import type { AgentRunner, RunnerId } from "./runners/types.ts";
import { Store } from "./store.ts";
import { CONFIDENCE_STAGES, readRating } from "./tutor/calibration.ts";
import { TutorError } from "./tutor/errors.ts";
import { readGoalId } from "./tutor/goals.ts";
import { Tutor } from "./tutor/tutor.ts";
import { xpRules } from "./tutor/xp.ts";
import type { AppState, GoalChoice, HomeworkUpload } from "./tutor/views.ts";

const DIST = join(import.meta.dirname, "..", "dist");
const NOT_BUILT = "The page hasn't been built yet. Run ./install.sh (install.cmd on Windows), or npm install and then npm run build.";
const MAX_BODY_BYTES = 15 * 1024 * 1024;
/** Prompts reach the AI tool on its command line, which Windows caps near 32,000 characters in all. */
const MAX_HOMEWORK_CHARS = 20_000;
const MAX_ANSWER_CHARS = 4_000;
const UPLOAD_TYPES: Record<string, string> = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
/** The built page and what Vite puts beside it. The pattern is the path guard: no "/" can follow "assets/". */
const STATIC_PATH = /^\/(assets\/[\w.-]+\.\w+)$/;
/** Every screen is a URL the page routes itself, so each one gets index.html. A dot means a file. */
const PAGE_PATH = /^\/(?!api\/|assets\/)[\w/-]*$/;
const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

// Only Docker changes the host: inside a container the server must listen on every interface, and
// the container is published on the computer's own 127.0.0.1 (see start.sh).
const { values } = parseArgs({
  options: { port: { type: "string", default: "4747" }, host: { type: "string", default: "127.0.0.1" }, open: { type: "boolean", default: false } },
});

mkdirSync(UPLOADS, { recursive: true });
const store = new Store(join(APP_HOME, "tutor.db"));
let runner: AgentRunner = plainFailures(await createRunner(await initialRunner()));
const tutor = new Tutor(store, () => runner);
/** Problems with a model call in flight; a second click can't start a parallel turn. */
const busy = new Set<string>();

/**
 * A failed AI call (a timeout, a login that ran out, a model that's gone) reaches the learner as one
 * plain sentence with the tool's own reason, instead of a server error; the details go to the log.
 */
function plainFailures(tool: AgentRunner): AgentRunner {
  const label = RUNNER_LABELS[tool.id];
  return {
    id: tool.id,
    readsFiles: tool.readsFiles,
    available: () => tool.available(),
    turn: (req) =>
      tool.turn(req).catch((err: unknown) => {
        if (err instanceof TutorError) throw err;
        console.error(err);
        const reason = failureReason(err);
        // opencode's free models go silent once their usage limit is reached, and say why only in opencode's own log.
        const next = tool.id === "opencode" && reason.startsWith("no reply")
          ? "Its free models stop answering for a while after heavy use, so try again later, or pick another AI tool from the menu."
          : "Try again, or pick another AI tool from the menu.";
        throw new TutorError(`${label} didn't answer (${reason}). ${next}`, 502);
      }),
  };
}

/** The tool's own reason, short and without the prefix the runner adds. */
function failureReason(err: unknown): string {
  const text = (err instanceof Error ? err.message : String(err)).replace(/^(claude|codex|opencode)(: | exited \S+: )/, "").replace(/\s+/g, " ").trim();
  const timedOut = /timed out after (\d+) ms/.exec(text);
  if (timedOut) return `no reply in ${Math.round(Number(timedOut[1]) / 1000)} seconds`;
  const reason = text.replace(/\.$/, "") || "no reason given";
  return reason.length > 160 ? `${reason.slice(0, 157)}...` : reason;
}

async function initialRunner(): Promise<RunnerId> {
  const saved = readRunnerId(store.setting("runner"));
  if (saved) return saved;
  // The Docker image starts on opencode, the one tool in it that needs no login.
  const preset = readRunnerId(process.env.PROXIMITY_TUTOR_RUNNER);
  if (preset) return preset;
  const installed = (await runnerStatuses()).find((s) => s.ok);
  return installed?.id ?? "claude";
}

/** Up to two path parameters from the route pattern; a group the pattern lacks is "". */
type Params = [string, string];
/** A request body is a JSON object; each route reads the fields it needs from it. */
type Body = Record<string, unknown>;
type Handler = (body: Body, params: Params) => Promise<unknown>;

const routes: [string, RegExp, Handler][] = [
  ["GET", /^\/api\/state$/, async (): Promise<AppState> => ({
    runner: runner.id,
    readsFiles: runner.readsFiles,
    runners: await runnerStatuses(),
    assignments: store.listAssignments(),
    progress: tutor.progress(),
    goals: tutor.goals(),
    xpRules: xpRules(),
  })],
  ["POST", /^\/api\/reset$/, async () => {
    if (busy.size) throw new TutorError("Wait for the tutor to finish its reply, then restart.", 409);
    tutor.reset();
    return { ok: true };
  }],
  ["POST", /^\/api\/runner$/, async (body) => {
    const id = readRunnerId(body.id);
    if (!id) throw new TutorError("Pick one of the AI tools listed.", 400);
    // The new tool takes over only once it's known to work.
    const next = plainFailures(await createRunner(id));
    const status = await next.available();
    if (!status.ok) throw new TutorError(`${id} isn't available: ${status.reason}`, 422);
    runner = next;
    store.setSetting("runner", id);
    return { runner: runner.id, readsFiles: runner.readsFiles };
  }],
  ["POST", /^\/api\/assignments$/, async (body) => {
    const upload = readUpload(body);
    const text = upload.text.trim() || null;
    if (!text && !upload.file) throw new TutorError("Paste the problems or attach a file.", 400);
    if (text && text.length > MAX_HOMEWORK_CHARS) {
      throw new TutorError(`That's more than the tutor can read at once. Paste up to ${MAX_HOMEWORK_CHARS.toLocaleString("en-US")} characters (about ten pages), and add the rest as another homework.`, 413);
    }
    if (upload.file && !runner.readsFiles) throw new TutorError("This AI model can't read files. Paste the problem text instead.", 422);
    const files = upload.file ? [await saveUpload(upload.file)] : [];
    return { id: await tutor.createAssignment({ text, files }) };
  }],
  ["GET", /^\/api\/assignments\/([\w-]+)$/, async (_, [id]) => tutor.assignmentView(id)],
  ["POST", /^\/api\/assignments\/([\w-]+)\/goal$/, async (body, [id]) => {
    tutor.setGoal(id, readGoalChoice(body));
    return tutor.assignmentView(id);
  }],
  ["POST", /^\/api\/assignments\/([\w-]+)\/confidence$/, async (body, [id]) => {
    const stage = oneOf(body.stage, CONFIDENCE_STAGES);
    if (!stage) throw new TutorError("Say which Confidence Check this is.", 400);
    return tutor.rateConfidence(id, stage, body.ratings);
  }],
  ["POST", /^\/api\/assignments\/([\w-]+)\/goal-check$/, async (body, [id]) => tutor.checkOwnGoal(id, body.met === true)],
  ["POST", /^\/api\/assignments\/([\w-]+)\/reviews\/([\w-]+)\/start$/, (_, [id, skill]) => exclusive(`review:${id}:${skill}`, () => tutor.startReview(id, skill))],
  ["POST", /^\/api\/assignments\/([\w-]+)\/checks\/([\w-]+)\/start$/, (_, [id, skill]) => exclusive(`check:${id}:${skill}`, () => tutor.startCheck(id, skill))],
  ["GET", /^\/api\/assignments\/([\w-]+)\/summary$/, async (_, [id]) => tutor.summary(id)],
  ["GET", /^\/api\/assignments\/([\w-]+)\/lessons\/([\w-]+)$/, (_, [id, skill]) => tutor.lesson(id, skill)],
  ["POST", /^\/api\/assignments\/([\w-]+)\/reflection$/, (body, [id]) => exclusive(`reflection:${id}`, () => tutor.reflect(id, requireText(body.text)))],
  ["POST", /^\/api\/problems\/([\w-]+)\/open$/, (_, [id]) => exclusive(id, () => tutor.open(id))],
  ["POST", /^\/api\/problems\/([\w-]+)\/attempt$/, (body, [id]) => exclusive(id, () => tutor.attempt(id, requireText(body.text), readRating(body.confidence)))],
  ["POST", /^\/api\/problems\/([\w-]+)\/hint$/, (_, [id]) => exclusive(id, () => tutor.hint(id))],
  ["POST", /^\/api\/problems\/([\w-]+)\/reveal$/, (_, [id]) => exclusive(id, () => tutor.reveal(id))],
  ["POST", /^\/api\/problems\/([\w-]+)\/explain$/, (body, [id]) => exclusive(id, () => tutor.explain(id, requireText(body.text)))],
  ["POST", /^\/api\/problems\/([\w-]+)\/transfer$/, (body, [id]) => exclusive(id, () => tutor.transfer(id, requireText(body.text), readRating(body.confidence)))],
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
  if (text.length > MAX_ANSWER_CHARS) throw new TutorError(`That's longer than the tutor can read in one step. Keep it under ${MAX_ANSWER_CHARS.toLocaleString("en-US")} characters.`, 413);
  return text;
}

function readUpload(body: Body): HomeworkUpload {
  return { text: typeof body.text === "string" ? body.text : "", file: readAttachment(body.file) };
}

function readAttachment(file: unknown): HomeworkUpload["file"] {
  if (file === null || file === undefined) return null;
  if (isRecord(file) && typeof file.name === "string" && typeof file.data === "string") return { name: file.name, data: file.data };
  throw new TutorError("That file didn't come through. Attach it again.", 400);
}

function readGoalChoice(body: Body): GoalChoice {
  const kind = readGoalId(body.kind);
  if (!kind) throw new TutorError("Pick one of the goals listed.", 400);
  return { kind };
}

async function saveUpload(file: NonNullable<HomeworkUpload["file"]>): Promise<string> {
  const ext = extname(file.name).toLowerCase();
  if (!UPLOAD_TYPES[ext]) throw new TutorError("Upload a PDF or an image (PNG, JPEG, or WebP).", 415);
  const path = join(UPLOADS, `${randomUUID()}${ext}`);
  await writeFile(path, Buffer.from(file.data, "base64"));
  return path;
}

async function serveStatic(res: ServerResponse, file: string): Promise<void> {
  const type = CONTENT_TYPES[extname(file)];
  const body = await readFile(join(DIST, file)).catch(() => null);
  if (!type || !body) {
    if (file !== "index.html") throw new TutorError("Not found.", 404);
    res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
    res.end(NOT_BUILT);
    return;
  }
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
}

function readBody(req: IncomingMessage): Promise<Body> {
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
        const body = chunks.length ? parseJson(Buffer.concat(chunks).toString("utf8")) : {};
        if (isRecord(body)) resolve(body);
        else reject(new TutorError("The request should be a JSON object.", 400));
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
    const file = url.pathname.match(STATIC_PATH)?.[1] ?? (PAGE_PATH.test(url.pathname) ? "index.html" : undefined);
    if (req.method === "GET" && file) return await serveStatic(res, file);
    const route = routes.find(([method, pattern]) => method === req.method && pattern.test(url.pathname));
    if (!route) throw new TutorError("Not found.", 404);
    const match = url.pathname.match(route[1]);
    if (!match) throw new TutorError("Not found.", 404);
    const params: Params = [match[1] ?? "", match[2] ?? ""];
    const result = await route[2](req.method === "POST" ? await readBody(req) : {}, params);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(result));
  } catch (err) {
    const status = err instanceof TutorError ? err.status : 500;
    if (status === 500) console.error(err);
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
  }
});

server.listen(Number(values.port), values.host, () => {
  const url = `http://localhost:${values.port}`;
  console.log(`Proximity Tutor is running at ${url} using ${runner.id}. Press Ctrl+C to stop.`);
  console.log(`Learner data: ${APP_HOME} (AI tools run in ${WORKDIR})`);
  if (!existsSync(join(DIST, "index.html"))) console.warn(NOT_BUILT);
  if (values.open) openBrowser(url);
});

function openBrowser(url: string): void {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}
