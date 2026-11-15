// The leak guard: before a tutor message is shown, check it against the privately solved
// answer and intermediate results, so a model that ignores its instructions can't hand
// over a step the learner hasn't reached.

/** Reduces math text to a comparable form, so "6x + 2", "6x+2", and "\(6x+2\)" all match. */
export function normalizeMath(text: string): string {
  return text
    .toLowerCase()
    .replace(/\\[()[\]]|\$/g, "")
    .replace(/\\left|\\right|\\cdot|\\times|[*×·]/g, "")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/\^\{(\w+)\}/g, "^$1")
    .replace(/[\s{}]/g, "");
}

/** Secrets shorter than this are too generic to flag (e.g. "2" or "x"). */
const MIN_SECRET_LENGTH = 3;

/**
 * Returns the first secret the message gives away, ignoring any the learner has already
 * written themselves, or null if the message is clean.
 */
export function findLeak(message: string, secrets: readonly string[], learnerText = ""): string | null {
  const said = normalizeMath(message);
  const known = normalizeMath(learnerText);
  return secrets.find((secret) => {
    const s = normalizeMath(secret);
    return s.length >= MIN_SECRET_LENGTH && said.includes(s) && !known.includes(s);
  }) ?? null;
}
