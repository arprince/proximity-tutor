import type { TurnRequest, TurnResult } from "./types.ts";

export const JSON_REPAIR =
  "Your last reply was not valid JSON. Repeat the same reply as only a JSON object matching the schema, with no other text.";

/** Runners without enforced structured output get one in-session retry when a reply should be JSON but isn't. */
export async function withJsonRetry(send: (req: TurnRequest) => Promise<TurnResult>, req: TurnRequest): Promise<TurnResult> {
  const first = await send(req);
  if (!req.schema || first.data !== undefined) return first;
  const second = await send({ sessionId: first.sessionId, system: req.system, message: JSON_REPAIR, files: [], schema: req.schema });
  return { ...second, durationMs: first.durationMs + second.durationMs, retried: true };
}
