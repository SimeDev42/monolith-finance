"use client";

import React, { useMemo } from "react";
import {
  BasicBlocksPlugin,
  BasicMarksPlugin,
  BlockquotePlugin,
  BoldPlugin,
  CodePlugin,
  H1Plugin,
  H2Plugin,
  H3Plugin,
  ItalicPlugin,
} from "@platejs/basic-nodes/react";
import { MarkdownPlugin } from "@platejs/markdown";
import { TablePlugin } from "@platejs/table/react";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Quote,
  ShieldAlert,
} from "lucide-react";
import {
  Plate,
  PlateContent,
  PlateElement,
  PlateLeaf,
  type PlateElementProps,
  type PlateLeafProps,
  usePlateEditor,
} from "platejs/react";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import { cleanExtractedMarkdown } from "@/lib/documents/markdown-clean";

function H1Element(props: PlateElementProps) {
  return <PlateElement as="h1" {...props} />;
}

function H2Element(props: PlateElementProps) {
  return <PlateElement as="h2" {...props} />;
}

function H3Element(props: PlateElementProps) {
  return <PlateElement as="h3" {...props} />;
}

function BlockquoteElement(props: PlateElementProps) {
  return <PlateElement as="blockquote" {...props} />;
}

function HrElement(props: PlateElementProps) {
  return (
    <PlateElement {...props}>
      <div contentEditable={false} className="py-2">
        <hr />
      </div>
      {props.children}
    </PlateElement>
  );
}

function ParagraphElement(props: PlateElementProps) {
  return <PlateElement as="p" {...props} />;
}

function TableElement(props: PlateElementProps) {
  return (
    <PlateElement {...props} className="overflow-x-auto my-3">
      <table>
        <tbody>{props.children}</tbody>
      </table>
    </PlateElement>
  );
}

function TableRowElement(props: PlateElementProps) {
  return <PlateElement as="tr" {...props} />;
}

function TableHeaderCellElement(props: PlateElementProps) {
  return <PlateElement as="th" {...props} />;
}

function TableCellElement(props: PlateElementProps) {
  return <PlateElement as="td" {...props} />;
}

function BoldLeaf(props: PlateLeafProps) {
  return (
    <PlateLeaf as="strong" className="font-semibold text-foreground" {...props} />
  );
}

function ItalicLeaf(props: PlateLeafProps) {
  return <PlateLeaf as="em" className="italic" {...props} />;
}

function CodeLeaf(props: PlateLeafProps) {
  return <PlateLeaf as="code" {...props} />;
}

function PlateMarkdownInner({
  initialMarkdown,
  onMarkdownChange,
  onRedactAndBlocklist,
}: {
  initialMarkdown: string;
  onMarkdownChange: (markdown: string) => void;
  onRedactAndBlocklist?: (selectedText: string) => void;
}) {
  const plugins = useMemo(
    () => [
      BasicBlocksPlugin,
      BasicMarksPlugin,
      TablePlugin,
      MarkdownPlugin.configure({
        options: {
          remarkPlugins: [remarkGfm],
        },
      }),
    ],
    []
  );

  const editor = usePlateEditor({
    plugins,
    override: {
      components: {
        h1: H1Element,
        h2: H2Element,
        h3: H3Element,
        p: ParagraphElement,
        blockquote: BlockquoteElement,
        hr: HrElement,
        table: TableElement,
        tr: TableRowElement,
        th: TableHeaderCellElement,
        td: TableCellElement,
        bold: BoldLeaf,
        italic: ItalicLeaf,
        code: CodeLeaf,
      },
    },
    value: (ed) => {
      const cleaned = cleanExtractedMarkdown(initialMarkdown || "");
      try {
        const nodes = ed.getApi(MarkdownPlugin).markdown.deserialize(cleaned);
        if (Array.isArray(nodes) && nodes.length > 0) {
          return nodes;
        }
      } catch {
        // Fallback below if malformed Markdown is passed
      }
      return [{ type: "p", children: [{ text: cleaned }] }];
    },
  });

  function syncMarkdown() {
    try {
      const md = editor.getApi(MarkdownPlugin).markdown.serialize();
      onMarkdownChange(md);
    } catch {
      // Ignore transient serialize errors during incomplete edits
    }
  }

  function handleRedactSelection() {
    if (!editor.selection) return;
    const selected = editor.api.string(editor.selection).trim();
    if (!selected) return;

    editor.tf.insertText("[REDACTED]");
    syncMarkdown();
    if (selected.length >= 2) {
      onRedactAndBlocklist?.(selected);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-background/70 overflow-hidden">
      {/* Editorial Plate Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.getTransforms(H1Plugin).h1.toggle();
              syncMarkdown();
            }}
            aria-label="Heading 1"
            title="Heading 1"
            className="h-7 w-7 p-0"
          >
            <Heading1 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.getTransforms(H2Plugin).h2.toggle();
              syncMarkdown();
            }}
            aria-label="Heading 2"
            title="Heading 2"
            className="h-7 w-7 p-0"
          >
            <Heading2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.getTransforms(H3Plugin).h3.toggle();
              syncMarkdown();
            }}
            aria-label="Heading 3"
            title="Heading 3"
            className="h-7 w-7 p-0"
          >
            <Heading3 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.getTransforms(BlockquotePlugin).blockquote.toggle();
              syncMarkdown();
            }}
            aria-label="Quote"
            title="Quote"
            className="h-7 w-7 p-0"
          >
            <Quote className="h-3.5 w-3.5" />
          </Button>

          <div className="mx-1 h-4 w-px bg-border" />

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.getTransforms(BoldPlugin).bold.toggle();
              syncMarkdown();
            }}
            aria-label="Bold"
            title="Bold"
            className="h-7 w-7 p-0"
          >
            <Bold className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.getTransforms(ItalicPlugin).italic.toggle();
              syncMarkdown();
            }}
            aria-label="Italic"
            title="Italic"
            className="h-7 w-7 p-0"
          >
            <Italic className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.getTransforms(CodePlugin).code.toggle();
              syncMarkdown();
            }}
            aria-label="Inline Code"
            title="Inline Code"
            className="h-7 w-7 p-0"
          >
            <Code className="h-3.5 w-3.5" />
          </Button>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleRedactSelection}
          title="Replace selected text with [REDACTED] and add to Personal PII Blocklist"
          className="h-7 gap-1.5 text-[11px] border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10"
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          Redact Selection
        </Button>
      </div>

      {/* Plate Document Canvas */}
      <Plate
        editor={editor}
        onChange={() => {
          syncMarkdown();
        }}
      >
        <PlateContent
          placeholder="Start editing English Markdown..."
          className="plate-editor min-h-[360px] max-h-[520px] overflow-y-auto px-6 py-5 focus:outline-none text-foreground"
        />
      </Plate>
    </div>
  );
}

export function PlateMarkdownEditor({
  docKey,
  initialMarkdown,
  onMarkdownChange,
  onRedactAndBlocklist,
}: {
  docKey: string | number;
  initialMarkdown: string;
  onMarkdownChange: (markdown: string) => void;
  onRedactAndBlocklist?: (selectedText: string) => void;
}) {
  return (
    <PlateMarkdownInner
      key={docKey}
      initialMarkdown={initialMarkdown}
      onMarkdownChange={onMarkdownChange}
      onRedactAndBlocklist={onRedactAndBlocklist}
    />
  );
}
