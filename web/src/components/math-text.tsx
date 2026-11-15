import { Fragment, useMemo } from "react";
import { renderTex, splitMath } from "@/lib/math";

/** Prose with LaTeX in it. The prose stays plain text; only KaTeX's own output is set as HTML. */
export function MathText({ text }: { text: string }) {
  const parts = useMemo(() => splitMath(text), [text]);
  return parts.map((part, i) =>
    part.kind === "text" ? (
      <Fragment key={i}>{part.text}</Fragment>
    ) : (
      <span key={i} dangerouslySetInnerHTML={{ __html: renderTex(part.tex, part.display) }} />
    ),
  );
}
