function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function cleanInlineHtml(html: string, brReplacement: string): string {
  let out = html
    .replace(/<br\s*\/?>/gi, brReplacement)
    .replace(/<(strong|b)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, "**$2**")
    .replace(/<(em|i)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, "*$2*")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "");
  out = decodeHtmlEntities(out);
  return out;
}

function convertHtmlTableToGfm(tableHtml: string): string {
  const rowMatches = tableHtml.match(/<tr(?:\s[^>]*)?>[\s\S]*?<\/tr>/gi) || [];
  if (rowMatches.length === 0) return "";

  const rows: string[][] = [];
  for (const rowHtml of rowMatches) {
    const cellRegex = /<(t[hd])(\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
    const cells: string[] = [];
    let match: RegExpExecArray | null;

    while ((match = cellRegex.exec(rowHtml)) !== null) {
      const attrs = match[2] || "";
      const rawCell = match[3] || "";
      const cleanedCell = cleanInlineHtml(rawCell, " ")
        .replace(/\|/g, "\\|")
        .replace(/\s+/g, " ")
        .trim();

      cells.push(cleanedCell);

      const colspanMatch = attrs.match(/colspan\s*=\s*["']?(\d+)/i);
      const colspan = colspanMatch ? Math.max(1, Number.parseInt(colspanMatch[1], 10)) : 1;
      for (let c = 1; c < colspan; c++) {
        cells.push("");
      }
    }

    if (cells.length > 0) {
      rows.push(cells);
    }
  }

  if (rows.length === 0) return "";

  const colCount = Math.max(...rows.map((r) => r.length));
  const paddedRows = rows.map((r) => {
    const next = [...r];
    while (next.length < colCount) next.push("");
    return next;
  });

  const header = paddedRows[0];
  const sep = header.map(() => "---");
  const lines = [
    `| ${header.join(" | ")} |`,
    `| ${sep.join(" | ")} |`,
    ...paddedRows.slice(1).map((r) => `| ${r.join(" | ")} |`),
  ];

  return `\n\n${lines.join("\n")}\n\n`;
}

/**
 * Converts HTML tables (`<table><tr><td>...`) and inline HTML/image stubs emitted by
 * OCRia-nano-1 / LiteParse into clean, pure GFM Markdown for PlateJS and Step 2 censoring.
 */
export function cleanExtractedMarkdown(input: string): string {
  if (!input) return "";

  let out = input.replace(/\r\n/g, "\n");

  // 1. Remove broken local image stubs like ![](img_p1_1.png)
  out = out.replace(/!\[[^\]]*\]\([^)]+\)/g, "");

  // 2. Convert every HTML <table>...</table> block into a pure GFM pipe table
  out = out.replace(/<table(?:\s[^>]*)?>[\s\S]*?<\/table>/gi, (tableHtml) =>
    convertHtmlTableToGfm(tableHtml)
  );

  // 3. Clean any remaining inline/block HTML outside tables
  out = out
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<(p|div)(?:\s[^>]*)?>/gi, "\n");
  out = cleanInlineHtml(out, "\n");

  return out
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
