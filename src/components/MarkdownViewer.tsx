"use client";

import React from "react";
import { cleanExtractedMarkdown } from "@/lib/documents/markdown-clean";

function getPlaceholderPillClass(token: string): string {
  if (/^\[(CPR|CODICE_FISCALE)\]$/.test(token)) {
    return "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35";
  }
  if (/^\[(IBAN|BANK_ACCOUNT)(?:_\d+)?\]$/.test(token)) {
    return "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/35";
  }
  if (/^\[(EMAIL|PHONE|CVR)(?:_\d+)?\]$/.test(token)) {
    return "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35";
  }
  if (/^\[PERSONAL(?:_\d+)?\]$/.test(token)) {
    return "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/35";
  }
  return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35";
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const tokenRegex = /(\[[A-Z][A-Z0-9_]{1,28}\]|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith("[") && token.endsWith("]")) {
      parts.push(
        <span
          key={key}
          className={`inline-flex items-center rounded px-1.5 py-0.5 mx-0.5 text-[11px] font-mono font-semibold border align-baseline ${getPlaceholderPillClass(
            token
          )}`}
        >
          {token}
        </span>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={key}
          className="rounded bg-muted px-1.5 py-0.5 text-xs font-mono text-emerald-700 dark:text-emerald-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={key} className="font-semibold text-foreground">
          {renderInline(token.slice(2, -2), `${key}-b`)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), `${key}-i`)}
        </em>
      );
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = parseTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export function MarkdownViewer({
  content,
  className = "",
}: {
  content: string;
  className?: string;
}) {
  const cleanedContent = cleanExtractedMarkdown(content);
  if (!cleanedContent.trim()) {
    return (
      <div className={`text-sm text-muted-foreground italic ${className}`}>
        No Markdown content yet.
      </div>
    );
  }

  const lines = cleanedContent.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      blocks.push(<hr key={blockKey++} className="border-border my-3" />);
      i++;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? "text-lg font-bold tracking-tight text-foreground mt-2 mb-1.5"
          : level === 2
          ? "text-base font-semibold tracking-tight text-emerald-700 dark:text-emerald-300 mt-4 mb-1.5 border-b border-border/60 pb-1"
          : "text-sm font-semibold text-foreground mt-3 mb-1";
      const HeadingTag =
        level === 1 ? "h1" : level === 2 ? "h2" : level === 3 ? "h3" : "h4";
      blocks.push(
        <HeadingTag key={blockKey++} className={cls}>
          {renderInline(text, `h-${blockKey}`)}
        </HeadingTag>
      );
      i++;
      continue;
    }

    // Markdown Table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|") && !isTableSeparator(lines[i])) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }

      blocks.push(
        <div key={blockKey++} className="my-3 overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-xs">
            <thead className="bg-muted/70 border-b border-border">
              <tr>
                {headers.map((h, idx) => (
                  <th
                    key={idx}
                    className="px-3 py-2 text-left font-semibold text-foreground whitespace-nowrap"
                  >
                    {renderInline(h, `th-${blockKey}-${idx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-muted/30">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-muted-foreground align-top">
                      {renderInline(row[cIdx] || "", `td-${blockKey}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={blockKey++}
          className="my-2 border-l-2 border-emerald-500/60 pl-3 py-1 text-xs text-muted-foreground italic bg-muted/20 rounded-r"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx}>{renderInline(ql, `bq-${blockKey}-${idx}`)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Bullet List
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={blockKey++} className="my-2 list-disc pl-5 space-y-1 text-sm text-muted-foreground">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ul-${blockKey}-${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered List
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={blockKey++} className="my-2 list-decimal pl-5 space-y-1 text-sm text-muted-foreground">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ol-${blockKey}-${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith(">") &&
      !/^---+$/.test(lines[i].trim()) &&
      !(lines[i].trim().includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }

    blocks.push(
      <p key={blockKey++} className="text-sm text-muted-foreground leading-relaxed my-1.5">
        {renderInline(paraLines.join(" "), `p-${blockKey}`)}
      </p>
    );
  }

  return <div className={`space-y-1 ${className}`}>{blocks}</div>;
}
