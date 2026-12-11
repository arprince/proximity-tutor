import { describe, expect, it } from "vitest";
import { renderTex, splitMath } from "@/lib/math";

describe("splitMath", () => {
  it("leaves prose alone", () => {
    expect(splitMath("No math here.")).toEqual([{ kind: "text", text: "No math here." }]);
  });

  it("finds inline and display math among prose", () => {
    expect(splitMath("Let \\(x^2\\) and \\[y\\] end")).toEqual([
      { kind: "text", text: "Let " },
      { kind: "math", tex: "x^2", display: false, source: "\\(x^2\\)" },
      { kind: "text", text: " and " },
      { kind: "math", tex: "y", display: true, source: "\\[y\\]" },
      { kind: "text", text: " end" },
    ]);
  });

  it("treats $$ as display math but a lone $ as money", () => {
    expect(splitMath("$$a$$")).toEqual([{ kind: "math", tex: "a", display: true, source: "$$a$$" }]);
    expect(splitMath("It costs $5 or $6.")).toEqual([{ kind: "text", text: "It costs $5 or $6." }]);
  });

  it("reads math that spans lines", () => {
    expect(splitMath("\\[a\n+b\\]")).toEqual([{ kind: "math", tex: "a\n+b", display: true, source: "\\[a\n+b\\]" }]);
  });

  it("returns nothing for an empty string", () => {
    expect(splitMath("")).toEqual([]);
  });
});

describe("renderTex", () => {
  it("renders KaTeX markup", () => {
    expect(renderTex("x^2", false)).toContain('class="katex"');
  });

  it("gives nothing for LaTeX it can't read, so it's shown as written", () => {
    expect(renderTex("\\frac{", false)).toBeNull();
    expect(renderTex("\\sqrt{x", false)).toBeNull();
  });

  it("escapes anything that isn't math", () => {
    expect(renderTex("<img src=x onerror=alert(1)>", false)).not.toContain("<img");
  });
});
