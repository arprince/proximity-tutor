import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";

function stubFetch(status: number, body: unknown) {
  const stub = vi.fn((_path: string, _init?: RequestInit) => Promise.resolve(new Response(JSON.stringify(body), { status })));
  vi.stubGlobal("fetch", stub);
  return stub;
}

function sent(stub: ReturnType<typeof stubFetch>) {
  const [path, init] = stub.mock.calls[0] ?? [];
  return { path, method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("api", () => {
  it("reads with GET", async () => {
    const stub = stubFetch(200, { id: "a1" });
    await expect(api.assignment("a1")).resolves.toEqual({ id: "a1" });
    expect(sent(stub)).toMatchObject({ path: "/api/assignments/a1", method: "GET" });
  });

  it("names a move in the path and sends only what the route reads", async () => {
    const stub = stubFetch(200, {});
    await api.move("p1", { kind: "attempt", text: "2x", confidence: 2 });
    expect(sent(stub)).toEqual({ path: "/api/problems/p1/attempt", method: "POST", body: { text: "2x", confidence: 2 } });
  });

  it("POSTs moves that carry nothing", async () => {
    const stub = stubFetch(200, {});
    await api.move("p1", { kind: "skip-transfer" });
    expect(sent(stub)).toEqual({ path: "/api/problems/p1/skip-transfer", method: "POST", body: {} });
  });

  it.each([
    ["check", "/api/assignments/a1/checks/power/start"],
    ["review", "/api/assignments/a1/reviews/power/start"],
  ] as const)("starts a %s", async (kind, path) => {
    const stub = stubFetch(200, {});
    await api.startVariant("a1", kind, "power");
    expect(sent(stub)).toMatchObject({ path, method: "POST" });
  });

  it.each([
    ["goal", () => api.setGoal("a1", { kind: "finish" }), "/api/assignments/a1/goal", { kind: "finish" }],
    ["goal check", () => api.checkOwnGoal("a1", true), "/api/assignments/a1/goal-check", { met: true }],
    ["confidence", () => api.rateConfidence("a1", "end", { power: 3 }), "/api/assignments/a1/confidence", { stage: "end", ratings: { power: 3 } }],
    ["reflection", () => api.reflect("a1", "Slow down."), "/api/assignments/a1/reflection", { text: "Slow down." }],
    ["runner", () => api.setRunner("codex"), "/api/runner", { id: "codex" }],
  ])("saves a %s", async (_name, call, path, body) => {
    const stub = stubFetch(200, {});
    await call();
    expect(sent(stub)).toEqual({ path, method: "POST", body });
  });

  it("raises the server's own message", async () => {
    stubFetch(409, { error: "The tutor is still answering your last step." });
    await expect(api.reset()).rejects.toThrow("The tutor is still answering your last step.");
  });

  it("raises a plain message when the server sends no JSON", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("Bad gateway", { status: 502 })));
    await expect(api.state()).rejects.toThrow("Request failed (502).");
  });
});
