// Tutor text mixes prose with LaTeX. Splitting it first lets React render the prose as ordinary
// text and only the math through KaTeX.

import katex from "katex";

/** A math part keeps its `source`, delimiters and all, to show as written if KaTeX can't read it. */
export type MathPart = { kind: "text"; text: string } | { kind: "math"; tex: string; display: boolean; source: string };

/** `\[ \]` and `$$ $$` are display math, `\( \)` is inline. A lone `$` is not math: it may be money. */
const MATH = /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)/g;

export function splitMath(source: string): MathPart[] {
  const parts: MathPart[] = [];
  let end = 0;
  for (const match of source.matchAll(MATH)) {
    if (match.index > end) parts.push({ kind: "text", text: source.slice(end, match.index) });
    const inline = match[3];
    const written = match[0];
    parts.push(inline === undefined ? { kind: "math", tex: match[1] ?? match[2] ?? "", display: true, source: written } : { kind: "math", tex: inline, display: false, source: written });
    end = match.index + match[0].length;
  }
  if (end < source.length) parts.push({ kind: "text", text: source.slice(end) });
  return parts;
}

/**
 * KaTeX's own markup, or null for LaTeX it can't read. A learner's broken math (or a model's) is
 * then shown as written, rather than as KaTeX's red error text.
 */
export function renderTex(tex: string, display: boolean): string | null {
  try {
    // Typed Unicode like ′ or √ renders fine; "ignore" keeps KaTeX from warning about it in the console.
    return katex.renderToString(tex, { displayMode: display, throwOnError: true, strict: "ignore" });
  } catch {
    return null;
  }
}
