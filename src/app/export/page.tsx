"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Database,
  Download,
  FileCode2,
  FileText,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useToast } from "@/components/ToastProvider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type {
  ExportFormat,
  ExportSectionCounts,
  ExportSectionKey,
} from "@/lib/export/safe-export";

type DatePreset = "all" | "3m" | "12m" | "custom";

const SECTION_META: Array<{
  key: ExportSectionKey;
  label: string;
  description: string;
  dateFiltered?: boolean;
}> = [
  {
    key: "accounts",
    label: "Accounts",
    description: "Balances, institutions, APR & currency (excludes IBANs & external IDs)",
  },
  {
    key: "transactions",
    label: "Transactions",
    description: "Anonymized merchants, amounts, categories & notes",
    dateFiltered: true,
  },
  {
    key: "monthlyCategorySummary",
    label: "Monthly Income & Expenses by Category",
    description: "Per-month totals and every category's income, expenses & net flow (excludes transfers)",
    dateFiltered: true,
  },
  {
    key: "categories",
    label: "Categories",
    description: "Income, expense & transfer taxonomy and budget groups",
  },
  {
    key: "budgets",
    label: "Budgets",
    description: "Monthly category limits, rollover & alert thresholds",
  },
  {
    key: "recurringItems",
    label: "Recurring Items",
    description: "Bills, subscriptions & expected income cadence",
  },
  {
    key: "holdings",
    label: "Investments & Holdings",
    description: "Asset classes, symbols, quantities, cost basis & market values",
  },
  {
    key: "goals",
    label: "Goals",
    description: "Savings & debt payoff targets and current progress",
  },
  {
    key: "netWorthSnapshots",
    label: "Net Worth History",
    description: "Historical monthly assets, liabilities & net worth (EUR)",
    dateFiltered: true,
  },
  {
    key: "documents",
    label: "Safe Documents (Vault Approved)",
    description: "SHA-256 verified English Markdown & structured templates only",
    dateFiltered: true,
  },
  {
    key: "rulesAndMemory",
    label: "Categorization Rules & Memory",
    description: "Pattern rules and normalized merchant category mappings",
  },
  {
    key: "settingsAndTemplates",
    label: "Settings & Custom Templates",
    description: "Display currency, FX rates & customized document templates",
  },
];

function computePresetBounds(preset: DatePreset): { fromMonth: string; toMonth: string } {
  if (preset === "all") return { fromMonth: "", toMonth: "" };
  const now = new Date();
  const toMonth = now.toISOString().slice(0, 7);
  const monthsBack = preset === "3m" ? 2 : 11;
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 1));
  const fromMonth = start.toISOString().slice(0, 7);
  return { fromMonth, toMonth };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function ExportPage() {
  const { toast } = useToast();
  const [selectedSections, setSelectedSections] = useState<ExportSectionKey[]>(() =>
    SECTION_META.map((s) => s.key)
  );
  const [format, setFormat] = useState<ExportFormat>("json");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [fromMonth, setFromMonth] = useState("");
  const [toMonth, setToMonth] = useState("");

  const [counts, setCounts] = useState<ExportSectionCounts | null>(null);
  const [loadingCounts, setLoadingCounts] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [exportResult, setExportResult] = useState<{
    format: ExportFormat;
    filename: string;
    content: string;
    byteLength: number;
  } | null>(null);

  const activeRange = useMemo(() => {
    if (datePreset === "all") return { fromMonth: null, toMonth: null };
    if (datePreset === "3m" || datePreset === "12m") {
      const b = computePresetBounds(datePreset);
      return { fromMonth: b.fromMonth || null, toMonth: b.toMonth || null };
    }
    return {
      fromMonth: fromMonth.trim() || null,
      toMonth: toMonth.trim() || null,
    };
  }, [datePreset, fromMonth, toMonth]);

  const fetchCounts = useCallback(async (range: { fromMonth: string | null; toMonth: string | null }) => {
    setLoadingCounts(true);
    try {
      const params = new URLSearchParams();
      if (range.fromMonth) params.set("fromMonth", range.fromMonth);
      if (range.toMonth) params.set("toMonth", range.toMonth);
      const query = params.toString();
      const res = await fetch(query ? `/api/export?${query}` : "/api/export");
      if (res.ok) {
        const data = await res.json();
        setCounts(data.counts || null);
      }
    } finally {
      setLoadingCounts(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void fetchCounts(activeRange);
    });
    return () => {
      active = false;
    };
  }, [activeRange, fetchCounts]);

  function toggleSection(key: ExportSectionKey) {
    setSelectedSections((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  }

  function handlePresetChange(next: DatePreset) {
    setDatePreset(next);
    if (next === "custom" && !fromMonth && !toMonth) {
      const defaults = computePresetBounds("12m");
      setFromMonth(defaults.fromMonth);
      setToMonth(defaults.toMonth);
    }
  }

  async function handleGenerateExport(e: React.FormEvent) {
    e.preventDefault();
    if (generating) return;
    if (selectedSections.length === 0) {
      setError("Select at least one database section to export.");
      return;
    }

    setGenerating(true);
    setError(null);
    setCopied(false);
    try {
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sections: selectedSections,
          format,
          dateRange: activeRange,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to generate export.");
        return;
      }
      setExportResult({
        format: data.format,
        filename: data.filename,
        content: data.content,
        byteLength: data.stats?.byteLength ?? data.content.length,
      });
    } catch {
      setError("Network error while generating export.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleCopy() {
    if (!exportResult) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(exportResult.content);
      } else {
        const ta = document.createElement("textarea");
        ta.value = exportResult.content;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        if (!ok) throw new Error("Copy command failed");
      }
      setCopied(true);
      toast({ title: "Copied safe export to clipboard", tone: "success" });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const msg = "Clipboard access is unavailable on this browser/connection — use Download instead.";
      setError(msg);
      toast({ title: "Copy unavailable", description: msg, tone: "error" });
    }
  }

  function handleDownload() {
    if (!exportResult) return;
    const mimeType =
      exportResult.format === "markdown"
        ? "text/markdown;charset=utf-8"
        : "application/json;charset=utf-8";
    const blob = new Blob([exportResult.content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = exportResult.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast({ title: `Downloaded ${exportResult.filename}`, tone: "success" });
  }

  return (
    <AppShell
      title="Safe Data Export"
      subtitle="Export anonymized, PII-free financial data and SHA-256 approved vault documents"
    >
      <div className="space-y-6">
        <Alert className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-4 w-4" />
          <AlertDescription className="text-xs">
            <strong>Always Safe / Anonymized:</strong> Exports never include IBANs, raw uncensored document text, original filenames, your PII blocklist, bank tokens, passwords, or encryption keys. Only Vault-approved documents are included.
          </AlertDescription>
        </Alert>

        {error && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column: Export Builder Form */}
          <Card className="xl:col-span-5">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Database className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Configure Safe Export
              </CardTitle>
              <CardDescription className="text-xs">
                Choose the database sections, optional date range, and output format.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleGenerateExport} className="space-y-5">
                {/* Date Range Filter */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold">Date Range</Label>
                    <span className="text-[11px] text-muted-foreground">
                      Filters transactions, net worth &amp; docs
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: "all", label: "All Time" },
                        { id: "3m", label: "Last 3m" },
                        { id: "12m", label: "Last 12m" },
                        { id: "custom", label: "Custom" },
                      ] as const
                    ).map((opt) => (
                      <Button
                        key={opt.id}
                        type="button"
                        size="sm"
                        variant={datePreset === opt.id ? "default" : "outline"}
                        onClick={() => handlePresetChange(opt.id)}
                        className="h-8 text-xs"
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>

                  {datePreset === "custom" && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">From (YYYY-MM)</Label>
                        <Input
                          type="month"
                          value={fromMonth}
                          onChange={(e) => setFromMonth(e.target.value)}
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">To (YYYY-MM)</Label>
                        <Input
                          type="month"
                          value={toMonth}
                          onChange={(e) => setToMonth(e.target.value)}
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Output Format */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold">Output Format</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={format === "json" ? "default" : "outline"}
                      onClick={() => setFormat("json")}
                      className="h-9 text-xs gap-2 justify-start"
                    >
                      <FileCode2 className="h-4 w-4" />
                      JSON Bundle
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={format === "markdown" ? "default" : "outline"}
                      onClick={() => setFormat("markdown")}
                      className="h-9 text-xs gap-2 justify-start"
                    >
                      <FileText className="h-4 w-4" />
                      Markdown Report
                    </Button>
                  </div>
                </div>

                {/* Sections Checkboxes */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold">
                      Database Sections ({selectedSections.length}/{SECTION_META.length})
                    </Label>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedSections(SECTION_META.map((s) => s.key))}
                        className="h-6 px-2 text-[11px]"
                      >
                        Select All
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedSections([])}
                        className="h-6 px-2 text-[11px]"
                      >
                        Clear
                      </Button>
                    </div>
                  </div>

                  <div className="divide-y divide-border/60 rounded-xl border border-border overflow-hidden">
                    {SECTION_META.map((section) => {
                      const checked = selectedSections.includes(section.key);
                      const count = counts?.[section.key];
                      return (
                        <label
                          key={section.key}
                          className={`flex items-start gap-2.5 p-2.5 cursor-pointer transition-colors ${
                            checked ? "bg-accent/40" : "hover:bg-muted/30"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSection(section.key)}
                            className="mt-0.5 h-4 w-4 rounded border-input accent-emerald-500"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-foreground">
                                {section.label}
                              </span>
                              <Badge variant="outline" className="text-[10px] font-mono shrink-0">
                                {loadingCounts && count === undefined ? "…" : count ?? 0}
                              </Badge>
                            </div>
                            <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                              {section.description}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={generating || selectedSections.length === 0}
                  className="w-full bg-primary text-primary-foreground hover:bg-primary/90 font-medium gap-2"
                >
                  {generating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Generating Safe Export...
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" />
                      Generate {format === "markdown" ? "Markdown" : "JSON"} Export
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Right Column: Live Export Preview & Download */}
          <Card className="xl:col-span-7 flex flex-col">
            <CardHeader className="pb-3 border-b border-border">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle className="text-sm break-all">
                    {exportResult ? exportResult.filename : "Export Preview"}
                  </CardTitle>
                  <CardDescription className="text-xs mt-0.5">
                    {exportResult
                      ? (() => {
                          const lineCount = exportResult.content.split("\n").length;
                          return `${exportResult.format.toUpperCase()} · ${formatBytes(exportResult.byteLength)} · ${lineCount} ${lineCount === 1 ? "line" : "lines"}`;
                        })()
                      : "Select sections on the left and click Generate Export to preview, copy, or download."}
                  </CardDescription>
                </div>

                {exportResult && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleCopy}
                      className="h-8 text-xs gap-1.5"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          Copied!
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy to Clipboard
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleDownload}
                      className="h-8 text-xs gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              {!exportResult ? (
                <div className="py-24 text-center space-y-2">
                  <p className="text-sm font-medium text-foreground">No export generated yet</p>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    Pick the parts of your database you want to include, choose JSON or Markdown, and generate a safe PII-scrubbed bundle ready for backups or external AI analysis.
                  </p>
                </div>
              ) : (
                <pre className="rounded-xl border border-border bg-muted/25 p-4 text-[11px] font-mono whitespace-pre-wrap max-h-[680px] overflow-y-auto leading-relaxed">
                  {exportResult.content}
                </pre>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
