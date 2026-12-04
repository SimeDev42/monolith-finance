import contextlib
import json
import os
import re
import sys


def extract_with_liteparse(file_path: str) -> tuple[str, int] | None:
    try:
        from liteparse import LiteParse

        parser = LiteParse(
            ocr_enabled=True,
            ocr_backend="ocria-nano",
            output_format="markdown",
            quiet=True,
        )
        result = parser.parse(file_path)
        text = (result.text or "").replace("\r\n", "\n").strip()
        text = re.sub(r"\n{4,}", "\n\n\n", text)
        page_count = int(result.total_pages or len(result.pages) or 1)
        if text:
            return text, page_count
        return None
    except Exception as exc:
        sys.stderr.write(f"liteparse failed, falling back: {exc}\n")
        return None


def extract_with_pymupdf_coords(file_path: str) -> tuple[str, int] | None:
    try:
        import pymupdf

        pages_out: list[str] = []
        with pymupdf.open(file_path) as doc:
            page_count = len(doc)
            for page in doc:
                data = page.get_text("dict")
                spans: list[tuple[float, float, float, str]] = []
                for block in data.get("blocks", []):
                    if block.get("type") != 0:
                        continue
                    for line in block.get("lines", []):
                        for span in line.get("spans", []):
                            txt = span.get("text", "")
                            if not txt or not txt.strip():
                                continue
                            x0, y0, x1, _ = span.get("bbox", (0.0, 0.0, 0.0, 0.0))
                            spans.append((round(y0, 1), float(x0), float(x1), txt))

                if not spans:
                    continue

                # Sort top-to-bottom then left-to-right and cluster into horizontal rows (<= 3.5pt tolerance)
                spans.sort(key=lambda s: (s[0], s[1]))
                rows: list[list[tuple[float, float, float, str]]] = []
                for sp in spans:
                    if not rows or abs(sp[0] - rows[-1][0][0]) > 3.5:
                        rows.append([sp])
                    else:
                        rows[-1].append(sp)

                line_strings: list[str] = []
                for row in rows:
                    row.sort(key=lambda s: s[1])
                    parts: list[str] = []
                    prev_x1: float | None = None
                    for _, x0, x1, txt in row:
                        clean = txt.strip()
                        if prev_x1 is not None:
                            gap = x0 - prev_x1
                            if gap > 18:
                                parts.append("   " + clean)
                            elif gap > 2:
                                parts.append(" " + clean)
                            else:
                                parts.append(clean)
                        else:
                            parts.append(clean)
                        prev_x1 = max(prev_x1 or x1, x1)
                    joined = "".join(parts).strip()
                    if joined:
                        line_strings.append(joined)

                if line_strings:
                    pages_out.append("\n".join(line_strings))

        markdown = "\n\n---\n\n".join(pages_out).strip()
        if markdown:
            return markdown, page_count
        return None
    except Exception as exc:
        sys.stderr.write(f"pymupdf-coord failed: {exc}\n")
        return None


def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Missing file path"}))
        return 1

    file_path = sys.argv[1]
    real_stdout = sys.stdout
    try:
        os.environ.setdefault("ORT_LOG_SEVERITY_LEVEL", "3")
        with contextlib.redirect_stdout(sys.stderr):
            lite_res = extract_with_liteparse(file_path)
            if lite_res is not None:
                text, page_count = lite_res
                engine = "ocria-nano"
            else:
                coord_res = extract_with_pymupdf_coords(file_path)
                if coord_res is None:
                    raise RuntimeError("No extractable text found in document.")
                text, page_count = coord_res
                engine = "pymupdf-coord"

        real_stdout.write(
            json.dumps(
                {
                    "markdown": text,
                    "pageCount": page_count,
                    "engine": engine,
                }
            )
            + "\n"
        )
        return 0
    except Exception as exc:
        sys.stderr.write(json.dumps({"error": str(exc)}) + "\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
