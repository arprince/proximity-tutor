/** Builds a one-page text PDF, used to exercise uploads without shipping a binary test file. */
export function makeTextPdf(lines: string[]): string {
  const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const body = lines.map((line) => `(${escape(line)}) Tj 0 -28 Td`).join(" ");
  const content = `BT /F1 14 Tf 60 740 Td ${body} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

export const SAMPLE_HOMEWORK = [
  "Homework 2.1  Derivatives",
  "1. Use the limit definition to find f'(x) for f(x) = 3x^2 + 2x.",
  "2. Find the derivative of g(x) = 5x^4 - 7.",
  "3. A ball's height is s(t) = 16t^2. Interpret s'(2).",
];
