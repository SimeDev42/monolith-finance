import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { cleanExtractedMarkdown } from "./markdown-clean";

const execFileAsync = promisify(execFile);

export type ExtractionEngine = "ocria-nano" | "pymupdf-coord" | "pdftotext";

export class PdfExtractionError extends Error {
  readonly code: "EMPTY_TEXT" | "PDFTOTEXT_FAILED";

  constructor(message: string, code: "EMPTY_TEXT" | "PDFTOTEXT_FAILED") {
    super(message);
    this.name = "PdfExtractionError";
    this.code = code;
  }
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function resolvePythonBinary(scriptPath: string): Promise<string | null> {
  if (!(await fileExists(scriptPath))) {
    return null;
  }
  const configured = process.env.PDF_PYTHON_BIN?.trim();
  if (configured && (await fileExists(configured))) {
    return configured;
  }
  const localVenv = path.join(/*turbopackIgnore: true*/ process.cwd(), ".venv-pdf", "bin", "python");
  if (await fileExists(localVenv)) {
    return localVenv;
  }
  return null;
}

async function extractWithLocalPythonPipeline(
  tmpPath: string
): Promise<{ text: string; pageCount: number; engine: "ocria-nano" | "pymupdf-coord" } | null> {
  const scriptPath = path.join(/*turbopackIgnore: true*/ process.cwd(), "scripts", "extract_pdf.py");
  const pythonBin = await resolvePythonBinary(scriptPath);

  if (!pythonBin) {
    return null;
  }

  try {
    const { stdout } = await execFileAsync(pythonBin, [scriptPath, tmpPath], {
      maxBuffer: 15 * 1024 * 1024,
      timeout: 60000,
    });
    const parsed = JSON.parse(stdout) as {
      markdown?: string;
      pageCount?: number;
      engine?: string;
    };
    const markdown = cleanExtractedMarkdown((parsed.markdown || "").trim());
    if (!markdown) return null;
    const engine: "ocria-nano" | "pymupdf-coord" =
      parsed.engine === "ocria-nano" ? "ocria-nano" : "pymupdf-coord";
    return {
      text: markdown,
      pageCount: typeof parsed.pageCount === "number" ? parsed.pageCount : 1,
      engine,
    };
  } catch {
    return null;
  }
}

/**
 * Extracts layout-aware Markdown/text from an in-memory PDF or image buffer locally
 * using optional Python OCR/PyMuPDF pipelines with poppler `pdftotext` fallback.
 * The temporary file is immediately deleted in `finally`.
 */
const ALLOWED_EXTENSIONS = new Set([".pdf", ".png", ".jpg", ".jpeg", ".webp"]);

export async function extractTextFromFileBuffer(
  buffer: Buffer,
  extension = ".pdf"
): Promise<{ text: string; pageCount: number; engine: ExtractionEngine }> {
  const normalizedExt = extension.startsWith(".")
    ? extension.toLowerCase()
    : `.${extension.toLowerCase()}`;
  const safeExt = ALLOWED_EXTENSIONS.has(normalizedExt) ? normalizedExt : ".pdf";
  const tmpPath = path.join(os.tmpdir(), `monolith-${crypto.randomUUID()}${safeExt}`);

  try {
    await fs.writeFile(tmpPath, buffer, { mode: 0o600 });

    const pythonRes = await extractWithLocalPythonPipeline(tmpPath);
    if (pythonRes) {
      return pythonRes;
    }

    if (safeExt !== ".pdf") {
      throw new PdfExtractionError(
        "Image OCR requires optional Python OCR dependencies (see README / requirements-ocr.txt). Text PDFs and pasted text work without Python.",
        "EMPTY_TEXT"
      );
    }

    const { stdout } = await execFileAsync(
      "pdftotext",
      ["-layout", "-enc", "UTF-8", tmpPath, "-"],
      { maxBuffer: 10 * 1024 * 1024, timeout: 30000 }
    );

    const normalizedCrLf = stdout.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const pageSegments = normalizedCrLf.split("\f");
    const nonEmptyPages = pageSegments.filter((p) => p.trim().length > 0);
    const pageCount = Math.max(nonEmptyPages.length, normalizedCrLf.trim() ? 1 : 0);

    const cleaned = pageSegments
      .map((page) =>
        page
          .split("\n")
          .map((line) => line.replace(/[ \t]+$/g, ""))
          .join("\n")
          .trim()
      )
      .filter((page) => page.length > 0)
      .join("\n\n---\n\n")
      .replace(/\n{4,}/g, "\n\n\n")
      .trim();

    if (!cleaned) {
      throw new PdfExtractionError(
        "No extractable text found in this PDF. It may be encrypted or empty.",
        "EMPTY_TEXT"
      );
    }

    return { text: cleaned, pageCount, engine: "pdftotext" };
  } catch (err) {
    if (err instanceof PdfExtractionError) throw err;
    const msg = err instanceof Error ? err.message : "Unknown document extraction failure";
    throw new PdfExtractionError(
      `Failed to extract text from document (it may be encrypted, password-protected, or corrupted): ${msg}`,
      "PDFTOTEXT_FAILED"
    );
  } finally {
    await fs.unlink(tmpPath).catch(() => {});
  }
}

export async function extractTextFromPdfBuffer(
  buffer: Buffer
): Promise<{ text: string; pageCount: number; engine: ExtractionEngine }> {
  return extractTextFromFileBuffer(buffer, ".pdf");
}

/**
 * Splits a layout-preserved line into columns when fields are separated by 2+ spaces.
 */
function splitLayoutColumns(line: string): string[] {
  return line
    .trim()
    .split(/\s{2,}/)
    .map((cell) => cell.trim())
    .filter((cell) => cell.length > 0);
}

/**
 * Deterministic fallback converting layout-preserved text into clean Markdown
 * when local Ollama is unavailable.
 */
export function convertLayoutTextToBasicMarkdown(text: string, title: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [`# ${title.trim() || "Document"}`, ""];

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      if (out[out.length - 1] !== "") out.push("");
      i++;
      continue;
    }

    if (trimmed === "---") {
      if (out[out.length - 1] !== "") out.push("");
      out.push("---", "");
      i++;
      continue;
    }

    // Preserve existing Markdown table lines directly
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      out.push(trimmed);
      i++;
      continue;
    }

    // Detect consecutive multi-column lines and convert into a Markdown table
    const firstCols = splitLayoutColumns(rawLine);
    if (firstCols.length >= 2) {
      const tableRows: string[][] = [firstCols];
      let j = i + 1;
      while (j < lines.length) {
        const nextLine = lines[j];
        const nextTrimmed = nextLine.trim();
        if (!nextTrimmed || nextTrimmed === "---") break;
        const nextCols = splitLayoutColumns(nextLine);
        if (nextCols.length < 2) break;
        tableRows.push(nextCols);
        j++;
      }

      if (tableRows.length >= 2) {
        const colCount = Math.max(...tableRows.map((r) => r.length));
        const normalizedRows = tableRows.map((r) => {
          const padded = [...r];
          while (padded.length < colCount) padded.push("");
          return padded.map((c) => c.replace(/\|/g, "\\|"));
        });

        const header = normalizedRows[0];
        const looksLikeHeader = header.every((cell) => !/\d+[.,]\d{2}/.test(cell));

        if (looksLikeHeader) {
          out.push(`| ${header.join(" | ")} |`);
          out.push(`| ${header.map(() => "---").join(" | ")} |`);
          for (const row of normalizedRows.slice(1)) {
            out.push(`| ${row.join(" | ")} |`);
          }
        } else {
          const genericHeader = Array.from({ length: colCount }, (_, idx) =>
            idx === 0 ? "Item" : idx === colCount - 1 ? "Value" : `Col ${idx + 1}`
          );
          out.push(`| ${genericHeader.join(" | ")} |`);
          out.push(`| ${genericHeader.map(() => "---").join(" | ")} |`);
          for (const row of normalizedRows) {
            out.push(`| ${row.join(" | ")} |`);
          }
        }
        out.push("");
        i = j;
        continue;
      }
    }

    // Heuristic section header: short non-numeric line ending with ':' or ALL CAPS
    const looksLikeHeading =
      (trimmed.endsWith(":") && trimmed.length <= 60 && !/\d+[.,]\d{2}/.test(trimmed)) ||
      (trimmed.length >= 3 &&
        trimmed.length <= 50 &&
        trimmed === trimmed.toUpperCase() &&
        /[A-ZÆØÅ]/.test(trimmed) &&
        !/^\d+$/.test(trimmed));

    if (looksLikeHeading) {
      if (out[out.length - 1] !== "") out.push("");
      out.push(`## ${trimmed.replace(/:$/, "")}`, "");
      i++;
      continue;
    }

    out.push(trimmed);
    i++;
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
