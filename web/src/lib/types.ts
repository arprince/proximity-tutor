// The shapes the server sends. They live with the server, so the two sides can't drift apart;
// `export type` is erased at build time, so no server code reaches the browser.

export type * from "../../../src/tutor/views.ts";
export type { RunnerId } from "../../../src/runners/types.ts";

/** Compile-time proof that a switch handled every case; reaching it at run time is a bug. */
export function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}
