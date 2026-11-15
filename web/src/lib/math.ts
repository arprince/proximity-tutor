// Tutor text mixes prose with LaTeX. Splitting it first lets React render the prose as ordinary
// text and only the math through KaTeX.

import katex from "katex";

export type MathPart = { kind: "text"; text: string } | { kind: "math"; tex: string; display: boolean };

/** `\[ \]` and `$$ $$` are display math, `\( \)` is inline. A lone `$` is not math: it may be money. */
const MATH = /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)/g;

export function splitMath(source: string): MathPart[] {
  const parts: MathPart[] = [];
  let end = 0;
  for (const match of source.matchAll(MATH)) {
    if (match.index > end) parts.push({ kind: "text", text: source.slice(end, match.index) });
    const inline = match[3];
    parts.push(inline === undefined ? { kind: "math", tex: match[1] ?? match[2] ?? "", display: true } : { kind: "math", tex: inline, display: false });
    end = match.index + match[0].length;
  }
  if (end < source.length) parts.push({ kind: "text", text: source.slice(end) });
  return parts;
}

/** KaTeX's own markup. Bad LaTeX comes back as red source text rather than an error. */
export function renderTex(tex: string, display: boolean): string {
  return katex.renderToString(tex, { displayMode: display, throwOnError: false });
}
