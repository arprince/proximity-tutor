// Turning untyped values (JSON from a model, a CLI, a request, or the database) into typed
// ones. Each boundary reads its value once with these, so nothing past it needs a cast.

/** `JSON.parse` that admits what it returns: anything. The only JSON.parse in the server. */
export function parseJson(text: string): unknown {
  return JSON.parse(text);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The value if it's one of `allowed`, else null. */
export function oneOf<const T>(value: unknown, allowed: readonly T[]): T | null {
  return allowed.find((a) => a === value) ?? null;
}

export function stringOr<T>(value: unknown, fallback: T): string | T {
  return typeof value === "string" ? value : fallback;
}

/** A field that should be a list of strings; anything else in it is dropped. */
export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
}

/** Compile-time proof that a switch handled every case; reaching it at run time is a bug. */
export function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}
