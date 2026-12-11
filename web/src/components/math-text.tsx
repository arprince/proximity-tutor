import { Fragment, useMemo } from "react";
import { renderTex, splitMath } from "@/lib/math";

/**
 * Prose with LaTeX in it. The prose stays plain text; only KaTeX's own output is set as HTML, and math
 * KaTeX can't read stays plain text too, as written.
 */
export function MathText({ text }: { text: string }) {
  const parts = useMemo(
    () => splitMath(text).map((part) => (part.kind === "text" ? { html: null, text: part.text } : { html: renderTex(part.tex, part.display), text: part.source })),
    [text],
  );
  return parts.map(({ html, text: plain }, i) => (html === null ? <Fragment key={i}>{plain}</Fragment> : <span key={i} dangerouslySetInnerHTML={{ __html: html }} />));
}
