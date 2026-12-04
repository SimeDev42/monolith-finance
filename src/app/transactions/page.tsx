"use client";

import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import Papa from "papaparse";
import {
  Plus,
  Upload,
  Wand2,
  Search,
  Trash2,
  Sparkles,
  Check,
  X,
  Loader2,
  Split,
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  SlidersHorizontal,
  RotateCcw,
} from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { getEffectiveMonth, shiftYearMonth } from "@/lib/finance/period";
import { normalizeCsvDate } from "@/lib/finance/csv";
import { TransactionInterviewModal } from "@/components/TransactionInterviewModal";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { AppShell } from "@/components/AppShell";
import { useCurrency } from "@/components/CurrencyContext";
import { convertMinorUnits, type CurrencyCode } from "@/lib/finance/currency";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface TxRow {
  id: number;
  accountId: number;
  categoryId: number | null;
  amount: number;
  currency: CurrencyCode;
  bookingDate: string;
  budgetMonth: string | null;
  merchant: string;
  description: string;
  notes: string;
  status: string;
  isTransfer: boolean;
}

interface AccountOption {
  id: number;
  name: string;
  currency: CurrencyCode;
}

interface CategoryOption {
  id: number;
  name: string;
  slug?: string;
  color: string;
}

interface RuleRow {
  id: number;
  pattern: string;
  categoryId: number;
}

interface AiSuggestionRow {
  id: number;
  transactionId: number;
  originalMerchant: string;
  suggestedMerchant: string;
  suggestedCategoryId: number | null;
  reason: string;
  amount: number;
  currency: CurrencyCode;
  bookingDate: string;
}

interface TransferLinkInfo {
  pairIndex: number;
  peerId: number;
  peerAccountName: string;
  direction: "out" | "in";
  peerDate: string;
}

type SortOption = "date_desc" | "date_asc" | "amount_desc" | "amount_asc";

const PAGE_SIZE_OPTIONS = [25, 50, 100, 200] as const;

const TYPE_FILTER_OPTIONS = [
  { value: "all", label: "All" },
  { value: "income", label: "Income" },
  { value: "expense", label: "Expenses" },
  { value: "transfer", label: "Transfers" },
  { value: "needs_review", label: "Needs Review" },
] as const;

function getVisiblePages(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  let start = Math.max(2, current - 1);
  let end = Math.min(total - 1, current + 1);
  if (current <= 3) {
    end = Math.min(total - 1, 4);
  } else if (current >= total - 2) {
    start = Math.max(2, total - 3);
  }
  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

export default function TransactionsPage() {
  const { displayCurrency, fxRates, formatNative, formatConverted } = useCurrency();
  const tableCardRef = useRef<HTMLDivElement | null>(null);
  const [txs, setTxs] = useState<TxRow[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [rules, setRules] = useState<RuleRow[]>([]);

  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [filterAccount, setFilterAccount] = useState("");
  const [filterCategory, setFilterCategory] = useState("");
  const [filterMonth, setFilterMonth] = useState("all");
  const [filterType, setFilterType] = useState("all");
  const [sortBy, setSortBy] = useState<SortOption>("date_desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [detectingTransfers, setDetectingTransfers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [interviewOpen, setInterviewOpen] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active || typeof window === "undefined") return;
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("month")) setFilterMonth(sp.get("month") || "all");
      if (sp.get("categoryId")) setFilterCategory(sp.get("categoryId") || "");
      if (sp.get("type")) setFilterType(sp.get("type") || "all");
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  const [showAdd, setShowAdd] = useState(false);
  const [showCsv, setShowCsv] = useState(false);
  const [showRules, setShowRules] = useState(false);

  const [newAccId, setNewAccId] = useState<number>(0);
  const [newCatId, setNewCatId] = useState<string>("");
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [newMerchant, setNewMerchant] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newDesc, setNewDesc] = useState("");

  const [rulePattern, setRulePattern] = useState("");
  const [ruleCatId, setRuleCatId] = useState<number>(0);

  const [csvAccountId, setCsvAccountId] = useState<number>(0);
  const [csvStatus, setCsvStatus] = useState<string | null>(null);
  const [learnBanner, setLearnBanner] = useState<{
    txId: number;
    categoryId: number;
    merchant: string;
  } | null>(null);
  const [detectMsg, setDetectMsg] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<AiSuggestionRow[]>([]);
  const [transferLinks, setTransferLinks] = useState<Record<number, TransferLinkInfo>>({});
  const [hoveredPair, setHoveredPair] = useState<number | null>(null);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiProgress, setAiProgress] = useState(0);
  const [aiElapsedSec, setAiElapsedSec] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<{
    kind: "tx" | "rule";
    id: number;
    label: string;
  } | null>(null);

  useEffect(() => {
    if (!aiGenerating) return;
    const timer = setInterval(() => {
      setAiElapsedSec((s) => s + 1);
      setAiProgress((p) => (p < 90 ? Math.min(90, p + Math.max(2, (90 - p) * 0.12)) : p));
    }, 500);
    return () => clearInterval(timer);
  }, [aiGenerating]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoadError(null);
      try {
        const params = new URLSearchParams();
        if (debouncedQ) params.set("q", debouncedQ);
        if (filterAccount) params.set("accountId", filterAccount);
        if (filterCategory) params.set("categoryId", filterCategory);
        if (filterMonth && filterMonth !== "all") params.set("month", filterMonth);
        if (filterType && filterType !== "all") params.set("type", filterType);

        const [res, sugRes] = await Promise.all([
          fetch(`/api/transactions?${params.toString()}`, { signal }),
          fetch("/api/ai/review", { signal }),
        ]);
        if (res.ok) {
          const data = await res.json();
          setTxs(data.transactions);
          setAccounts(data.accounts);
          setCategories(data.categories);
          setRules(data.rules);
          setTransferLinks(data.transferLinks || {});
          setNewAccId((prev) => prev || data.accounts[0]?.id || 0);
          setCsvAccountId((prev) => prev || data.accounts[0]?.id || 0);
          setRuleCatId((prev) => prev || data.categories[0]?.id || 0);
        } else {
          const errBody = await res.json().catch(() => null);
          setLoadError(errBody?.error || `Failed to load transactions (${res.status})`);
        }
        if (sugRes.ok) {
          const sData = await sugRes.json();
          setSuggestions(sData.suggestions || []);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setLoadError("Network error while loading transactions.");
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [debouncedQ, filterAccount, filterCategory, filterMonth, filterType]
  );

  useEffect(() => {
    const controller = new AbortController();
    Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        void load(controller.signal);
      }
    });
    return () => controller.abort();
  }, [load]);

  async function updateTx(id: number, patch: Record<string, unknown>) {
    const res = await fetch("/api/transactions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    if (res.ok) {
      const data = await res.json();
      if (patch.categoryId && data.learnedMerchant && !patch.applyToSimilar) {
        setLearnBanner({
          txId: id,
          categoryId: Number(patch.categoryId),
          merchant: data.learnedMerchant,
        });
      } else if (patch.applyToSimilar) {
        setLearnBanner(null);
      }
    }
    load();
  }

  async function detectTransfersAndRoundups() {
    if (detectingTransfers) return;
    setDetectingTransfers(true);
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "detect_transfers" }),
      });
      if (res.ok) {
        const data = await res.json();
        const pairs = Number(data.detectedPairs || 0);
        const roundups = Number(data.detectedRoundups || 0);
        setDetectMsg(
          `Marked ${pairs} transfer ${pairs === 1 ? "pair" : "pairs"} and ${roundups} spare-change ${roundups === 1 ? "roundup" : "roundups"}.`
        );
        load();
      }
    } finally {
      setDetectingTransfers(false);
    }
  }

  async function generateAiSuggestions() {
    setAiGenerating(true);
    setAiProgress(12);
    try {
      const res = await fetch("/api/ai/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate" }),
      });
      setAiProgress(100);
      const data = await res.json();
      if (data.message) setDetectMsg(data.message);
      else {
        const count = data.generated || 0;
        setDetectMsg(
          `AI proposed ${count} transaction ${count === 1 ? "cleanup" : "cleanups"} for your review.`
        );
      }
      load();
    } finally {
      setAiGenerating(false);
      setAiProgress(0);
      setAiElapsedSec(0);
    }
  }

  async function handleSuggestionAction(
    action: "approve" | "reject" | "approve_all",
    s?: AiSuggestionRow
  ) {
    await fetch("/api/ai/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        s
          ? {
              action,
              id: s.id,
              merchant: s.suggestedMerchant,
              categoryId: s.suggestedCategoryId,
            }
          : { action }
      ),
    });
    load();
  }

  async function deleteTx(id: number) {
    await fetch(`/api/transactions?id=${id}`, { method: "DELETE" });
    load();
  }

  async function handleAddTx(e: React.FormEvent) {
    e.preventDefault();
    await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId: newAccId,
        categoryId: newCatId ? Number(newCatId) : undefined,
        bookingDate: newDate,
        merchant: newMerchant,
        amountMajor: newAmount,
        description: newDesc,
      }),
    });
    setShowAdd(false);
    setNewMerchant("");
    setNewAmount("");
    setNewDesc("");
    load();
  }

  async function handleCsvFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !csvAccountId) return;
    setCsvStatus("Parsing CSV...");
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        const rows = results.data
          .map((r) => {
            const date = r.date || r.Date || r.booking_date || r.Bogført || r.Dato || "";
            const amount = r.amount || r.Amount || r.Beløb || r.Importo || "0";
            const merchant = r.merchant || r.Merchant || r.Tekst || r.Description || r.Descrizione || "Imported";
            const description = r.description || r.Description || r.Descrizione || "";
            const normalizedDate = normalizeCsvDate(date);
            return { bookingDate: normalizedDate, amountMajor: amount, merchant, description };
          })
          .filter((r) => r.merchant);

        const res = await fetch("/api/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "csv", accountId: csvAccountId, rows }),
        });
        const data = await res.json();
        setCsvStatus(`Imported ${data.imported} new, skipped ${data.skipped} duplicates.`);
        load();
      },
    });
  }

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    await fetch("/api/rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pattern: rulePattern, categoryId: ruleCatId }),
    });
    setRulePattern("");
    load();
  }

  async function applyRulesNow() {
    await fetch("/api/rules", { method: "PATCH" });
    load();
  }

  async function deleteRule(id: number) {
    await fetch(`/api/rules?id=${id}`, { method: "DELETE" });
    load();
  }

  const accById = useMemo(
    () => Object.fromEntries(accounts.map((a) => [a.id, a])),
    [accounts]
  );
  const catById = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories]
  );

  const sortedTxs = useMemo(() => {
    const copy = [...txs];
    copy.sort((a, b) => {
      if (sortBy === "date_asc") {
        return a.bookingDate.localeCompare(b.bookingDate) || a.id - b.id;
      }
      if (sortBy === "amount_desc") {
        const magB = Math.abs(convertMinorUnits(b.amount, b.currency, displayCurrency, fxRates));
        const magA = Math.abs(convertMinorUnits(a.amount, a.currency, displayCurrency, fxRates));
        return magB - magA || b.bookingDate.localeCompare(a.bookingDate);
      }
      if (sortBy === "amount_asc") {
        const magA = Math.abs(convertMinorUnits(a.amount, a.currency, displayCurrency, fxRates));
        const magB = Math.abs(convertMinorUnits(b.amount, b.currency, displayCurrency, fxRates));
        return magA - magB || b.bookingDate.localeCompare(a.bookingDate);
      }
      return b.bookingDate.localeCompare(a.bookingDate) || b.id - a.id;
    });
    return copy;
  }, [txs, sortBy, displayCurrency, fxRates]);

  const filteredSummary = useMemo(() => {
    let inflowMinor = 0;
    let outflowMinor = 0;
    let transferCount = 0;
    for (const tx of txs) {
      if (tx.isTransfer) {
        transferCount++;
        continue;
      }
      const amt = convertMinorUnits(tx.amount, tx.currency, displayCurrency, fxRates);
      if (amt >= 0) inflowMinor += amt;
      else outflowMinor += Math.abs(amt);
    }
    return { inflowMinor, outflowMinor, transferCount };
  }, [txs, displayCurrency, fxRates]);

  const hasActiveFilters = Boolean(
    q.trim() || filterAccount || filterCategory || filterMonth !== "all" || filterType !== "all"
  );

  function clearAllFilters() {
    setQ("");
    setDebouncedQ("");
    setFilterAccount("");
    setFilterCategory("");
    setFilterMonth("all");
    setFilterType("all");
    setPage(1);
  }

  const totalPages = Math.max(1, Math.ceil(sortedTxs.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pagedTxs = sortedTxs.slice(pageStart, pageStart + pageSize);
  const visiblePages = useMemo(
    () => getVisiblePages(safePage, totalPages),
    [safePage, totalPages]
  );

  function goToPage(nextPage: number) {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    setPage(clamped);
    tableCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  const activeChips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (q.trim()) {
    activeChips.push({
      key: "q",
      label: `Search: "${q.trim()}"`,
      onClear: () => {
        setQ("");
        setDebouncedQ("");
        setPage(1);
      },
    });
  }
  if (filterType !== "all") {
    const typeLabel = TYPE_FILTER_OPTIONS.find((t) => t.value === filterType)?.label ?? filterType;
    activeChips.push({
      key: "type",
      label: `Type: ${typeLabel}`,
      onClear: () => {
        setFilterType("all");
        setPage(1);
      },
    });
  }
  if (filterAccount) {
    activeChips.push({
      key: "account",
      label: `Account: ${accById[Number(filterAccount)]?.name ?? "Selected"}`,
      onClear: () => {
        setFilterAccount("");
        setPage(1);
      },
    });
  }
  if (filterCategory) {
    activeChips.push({
      key: "category",
      label: `Category: ${
        filterCategory === "uncategorized"
          ? "Uncategorized"
          : (catById[Number(filterCategory)]?.name ?? "Selected")
      }`,
      onClear: () => {
        setFilterCategory("");
        setPage(1);
      },
    });
  }
  if (filterMonth !== "all") {
    activeChips.push({
      key: "month",
      label: `Month: ${filterMonth}`,
      onClear: () => {
        setFilterMonth("all");
        setPage(1);
      },
    });
  }

  return (
    <AppShell
      title="Transactions Ledger"
      subtitle="Search, categorize, import CSVs, and automate rules across all accounts"
      onSynced={() => void load()}
    >
      <div className="space-y-4">
        {/* Tier 1: Type Segment Pills + Toolbar Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Filter by transaction type"
            className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/40 p-0.5 gap-0.5"
          >
            {TYPE_FILTER_OPTIONS.map((opt) => {
              const active = filterType === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setFilterType(opt.value);
                    setPage(1);
                  }}
                  className={`h-7 rounded-md px-2.5 text-xs transition-colors whitespace-nowrap ${
                    active
                      ? "bg-background text-foreground font-medium shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setInterviewOpen(true)}
              className="h-8 text-xs gap-1.5"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Interview
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={generateAiSuggestions}
              disabled={aiGenerating}
              className="h-8 text-xs gap-1.5"
            >
              {aiGenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              )}
              {aiGenerating ? "Analyzing..." : "AI Cleanup"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={detectTransfersAndRoundups}
              disabled={detectingTransfers}
              className="h-8 text-xs gap-1.5"
            >
              {detectingTransfers ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowRightLeft className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />
              )}
              Detect Transfers
            </Button>
            <Button
              type="button"
              variant={showRules ? "secondary" : "outline"}
              size="sm"
              aria-pressed={showRules}
              onClick={() => setShowRules((v) => !v)}
              className="h-8 text-xs gap-1.5"
            >
              <Wand2 className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />
              Rules ({rules.length})
            </Button>
            <Button
              type="button"
              variant={showCsv ? "secondary" : "outline"}
              size="sm"
              aria-pressed={showCsv}
              onClick={() => setShowCsv((v) => !v)}
              className="h-8 text-xs gap-1.5"
            >
              <Upload className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Import CSV
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setShowAdd(true)}
              className="h-8 text-xs font-semibold gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Transaction
            </Button>
          </div>
        </div>

        {/* Tier 2: Unified Filter & Live Summary Card */}
        <div className="rounded-xl border border-border bg-card/60 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5 pointer-events-none" />
              <Input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
                placeholder="Search merchant or notes..."
                aria-label="Search transactions"
                className="h-9 pl-9 pr-8 bg-background/80"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => {
                    setQ("");
                    setDebouncedQ("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <NativeSelect
              aria-label="Filter by account"
              value={filterAccount}
              onChange={(e) => {
                setFilterAccount(e.target.value);
                setPage(1);
              }}
              className="h-9 sm:w-auto bg-background/80"
            >
              <option value="">All Accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            </NativeSelect>

            <NativeSelect
              aria-label="Filter by category"
              value={filterCategory}
              onChange={(e) => {
                setFilterCategory(e.target.value);
                setPage(1);
              }}
              className="h-9 sm:w-auto bg-background/80"
            >
              <option value="">All Categories</option>
              <option value="uncategorized">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>

            <div className="inline-flex items-center rounded-md border border-input bg-background/80 h-9">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => {
                  const base = filterMonth === "all" ? new Date().toISOString().slice(0, 7) : filterMonth;
                  setFilterMonth(shiftYearMonth(base, -1));
                  setPage(1);
                }}
                className="flex h-full w-8 items-center justify-center text-muted-foreground hover:text-foreground border-r border-input/70 transition-colors"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <input
                type="month"
                aria-label="Filter by budget month"
                value={filterMonth === "all" ? "" : filterMonth}
                onChange={(e) => {
                  setFilterMonth(e.target.value || "all");
                  setPage(1);
                }}
                title="Filter by Budget Month"
                className="h-full bg-transparent px-1.5 text-xs focus:outline-none w-[124px]"
              />
              <button
                type="button"
                aria-label="Next month"
                onClick={() => {
                  const base = filterMonth === "all" ? new Date().toISOString().slice(0, 7) : filterMonth;
                  setFilterMonth(shiftYearMonth(base, 1));
                  setPage(1);
                }}
                className="flex h-full w-8 items-center justify-center text-muted-foreground hover:text-foreground border-l border-input/70 transition-colors"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              {filterMonth !== "all" && (
                <button
                  type="button"
                  aria-label="Clear month filter"
                  onClick={() => {
                    setFilterMonth("all");
                    setPage(1);
                  }}
                  title="Show all months"
                  className="flex h-full items-center gap-1 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground border-l border-input/70 transition-colors"
                >
                  <X className="h-3 w-3" />
                  <span>All</span>
                </button>
              )}
            </div>

            <NativeSelect
              aria-label="Sort transactions"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as SortOption);
                setPage(1);
              }}
              className="h-9 sm:w-auto bg-background/80"
            >
              <option value="date_desc">Newest first</option>
              <option value="date_asc">Oldest first</option>
              <option value="amount_desc">Largest amount</option>
              <option value="amount_asc">Smallest amount</option>
            </NativeSelect>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {hasActiveFilters ? (
                <>
                  {activeChips.map((chip) => (
                    <Badge
                      key={chip.key}
                      variant="secondary"
                      className="gap-1.5 pr-1 font-normal text-[11px]"
                    >
                      <span>{chip.label}</span>
                      <button
                        type="button"
                        onClick={chip.onClear}
                        aria-label={`Remove ${chip.label}`}
                        className="rounded p-0.5 text-muted-foreground hover:text-foreground transition-colors"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={clearAllFilters}
                    className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground gap-1"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset filters
                  </Button>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Showing all transactions</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 tabular-nums text-muted-foreground">
              <span>
                {txs.length} {txs.length === 1 ? "transaction" : "transactions"}
              </span>
              {filteredSummary.inflowMinor > 0 && (
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  In {formatNative(filteredSummary.inflowMinor, displayCurrency, { showSign: true })}
                </span>
              )}
              {filteredSummary.outflowMinor > 0 && (
                <span className="text-rose-600 dark:text-rose-400 font-medium">
                  Out {formatNative(-filteredSummary.outflowMinor, displayCurrency)}
                </span>
              )}
            </div>
          </div>
        </div>

        {showCsv && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">CSV Import (columns: date, amount, merchant, description)</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <NativeSelect
                value={csvAccountId}
                onChange={(e) => setCsvAccountId(Number(e.target.value))}
                className="sm:w-auto"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </NativeSelect>
              <Input type="file" accept=".csv" onChange={handleCsvFile} className="w-auto text-xs" />
              {csvStatus && <span className="text-xs text-emerald-600 dark:text-emerald-400">{csvStatus}</span>}
            </CardContent>
          </Card>
        )}

        {showRules && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-sm">Auto-Categorization Rules</CardTitle>
              <Button variant="secondary" size="sm" onClick={applyRulesNow}>
                Apply Rules to Uncategorized
              </Button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddRule} className="flex flex-wrap gap-2">
                <Input
                  required
                  value={rulePattern}
                  onChange={(e) => setRulePattern(e.target.value)}
                  placeholder="Regex or keyword (e.g. netto|fotex)"
                  className="flex-1 min-w-[200px]"
                />
                <NativeSelect
                  value={ruleCatId}
                  onChange={(e) => setRuleCatId(Number(e.target.value))}
                  className="sm:w-auto"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
                <Button type="submit" size="sm" className="font-semibold">
                  Add Rule
                </Button>
              </form>
              {rules.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {rules.map((r) => (
                    <Badge key={r.id} variant="outline" className="gap-1.5 py-1 text-xs">
                      <span className="font-mono">{r.pattern}</span>
                      <span className="text-muted-foreground">→ {catById[r.categoryId]?.name || "Cat"}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDelete({
                            kind: "rule",
                            id: r.id,
                            label: r.pattern,
                          })
                        }
                        aria-label={`Delete rule ${r.pattern}`}
                        className="text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {detectMsg && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
            <span>{detectMsg}</span>
            <button onClick={() => setDetectMsg(null)} className="underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {learnBanner && (
          <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs text-cyan-800 dark:text-cyan-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              Learned merchant <strong className="font-mono">{learnBanner.merchant}</strong> for future syncs.
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                className="h-7 text-xs"
                onClick={() =>
                  updateTx(learnBanner.txId, {
                    categoryId: learnBanner.categoryId,
                    applyToSimilar: true,
                  })
                }
              >
                Apply to all similar past transactions
              </Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setLearnBanner(null)}>
                Close
              </Button>
            </div>
          </div>
        )}

        {aiGenerating && (
          <Card className="border-emerald-500/30 bg-emerald-500/5">
            <CardContent className="pt-5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-300">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {aiProgress < 35
                      ? "Scanning uncategorized & raw transactions..."
                      : aiProgress < 70
                      ? "Local AI model is cleaning merchant names & predicting categories..."
                      : "Building your supervised review queue..."}
                  </span>
                </div>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {Math.floor(aiElapsedSec / 2)}s · {Math.round(aiProgress)}%
                </span>
              </div>
              <Progress value={aiProgress} className="h-2" />
            </CardContent>
          </Card>
        )}

        {suggestions.length > 0 && (
          <Card className="border-emerald-500/30 bg-emerald-500/5">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                AI Review Queue ({suggestions.length} pending your approval)
              </CardTitle>
              <Button
                size="sm"
                onClick={() => handleSuggestionAction("approve_all")}
                className="font-semibold h-7 text-xs"
              >
                Approve All
              </Button>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {suggestions.map((s) => (
                <div
                  key={s.id}
                  className="rounded-lg border border-border bg-background/80 p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-[200px]">
                    <div className="text-muted-foreground">
                      Original: <span className="font-mono text-foreground">{s.originalMerchant}</span> ·{" "}
                      {s.bookingDate} ({formatNative(s.amount, s.currency, { showSign: true })})
                    </div>
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400">{s.reason}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={s.suggestedMerchant}
                      onChange={(e) =>
                        setSuggestions((prev) =>
                          prev.map((row) =>
                            row.id === s.id ? { ...row, suggestedMerchant: e.target.value } : row
                          )
                        )
                      }
                      className="h-8 w-44 text-xs"
                    />
                    <NativeSelect
                      value={s.suggestedCategoryId ?? ""}
                      onChange={(e) =>
                        setSuggestions((prev) =>
                          prev.map((row) =>
                            row.id === s.id
                              ? { ...row, suggestedCategoryId: e.target.value ? Number(e.target.value) : null }
                              : row
                          )
                        )
                      }
                      className="h-8 w-auto px-2 text-xs"
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                    <Button
                      size="icon"
                      variant="secondary"
                      onClick={() => handleSuggestionAction("approve", s)}
                      title="Approve & Learn"
                      className="h-8 w-8 text-emerald-600 dark:text-emerald-400"
                    >
                      <Check className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => handleSuggestionAction("reject", s)}
                      title="Reject"
                      className="h-8 w-8 text-rose-600 dark:text-rose-400"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <Card ref={tableCardRef}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Budget Mo</TableHead>
                <TableHead>Merchant</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Transfer</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && txs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-xs text-muted-foreground">
                    Loading transactions...
                  </TableCell>
                </TableRow>
              ) : loadError && txs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-xs text-rose-600 dark:text-rose-400">
                    {loadError}{" "}
                    <button
                      type="button"
                      onClick={() => void load()}
                      className="underline ml-2 cursor-pointer"
                    >
                      Retry
                    </button>
                  </TableCell>
                </TableRow>
              ) : txs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-xs text-muted-foreground">
                    No transactions found. Sync an Enable Banking account, import a CSV, or add a transaction manually.
                  </TableCell>
                </TableRow>
              ) : (
                pagedTxs.map((tx) => {
                  const catSlug = tx.categoryId ? catById[tx.categoryId]?.slug : undefined;
                  const effMonth = getEffectiveMonth(tx, catSlug);
                  const isShifted = !tx.budgetMonth && effMonth !== tx.bookingDate.slice(0, 7);
                  const linkInfo = transferLinks[tx.id];
                  const isPairHighlighted = hoveredPair !== null && linkInfo?.pairIndex === hoveredPair;
                  return (
                  <TableRow
                    key={tx.id}
                    className={
                      isPairHighlighted
                        ? "bg-cyan-500/15 ring-1 ring-inset ring-cyan-500/40"
                        : undefined
                    }
                  >
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {tx.bookingDate}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <input
                          type="month"
                          aria-label={`Budget month for ${tx.merchant}`}
                          value={effMonth}
                          onChange={(e) => updateTx(tx.id, { budgetMonth: e.target.value || null })}
                          title={isShifted ? "Auto-shifted to incoming month (paid day 25+)" : "Effective budget month"}
                          className="h-7 rounded border border-input bg-background px-1.5 text-[11px] font-mono"
                        />
                        {tx.amount > 0 && !tx.isTransfer && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Split ${tx.merchant} with previous month`}
                            onClick={() => updateTx(tx.id, { splitPreviousMonth: true })}
                            title="Split 50/50 with previous month (e.g. combined Oct+Nov SU)"
                            className="h-7 w-7 text-muted-foreground hover:text-cyan-600 dark:hover:text-cyan-400"
                          >
                            <Split className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs min-w-[200px] max-w-[260px]">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <input
                          key={`${tx.id}-m-${tx.merchant}`}
                          defaultValue={tx.merchant}
                          title={tx.merchant}
                          aria-label={`Merchant for transaction ${tx.id}`}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val && val !== tx.merchant) updateTx(tx.id, { merchant: val });
                          }}
                          className="block w-full min-w-0 bg-transparent font-medium focus:outline-none focus:bg-muted/50 rounded px-1 -mx-1 truncate"
                        />
                        <input
                          key={`${tx.id}-n-${tx.notes || tx.description}`}
                          defaultValue={tx.notes || tx.description}
                          title={tx.notes || tx.description || "Add note"}
                          aria-label={`Note for ${tx.merchant}`}
                          placeholder="Add note..."
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val !== (tx.notes || tx.description)) updateTx(tx.id, { notes: val });
                          }}
                          className="block w-full min-w-0 bg-transparent text-[11px] text-muted-foreground focus:outline-none focus:bg-muted/50 rounded px-1 -mx-1 truncate"
                        />
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {accById[tx.accountId]?.name || "Account"}
                    </TableCell>
                    <TableCell>
                      <NativeSelect
                        value={tx.categoryId ?? ""}
                        onChange={(e) =>
                          updateTx(tx.id, { categoryId: e.target.value ? Number(e.target.value) : null })
                        }
                        className="h-7 w-auto px-2 text-xs"
                      >
                        <option value="">Uncategorized</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={tx.isTransfer}
                          onCheckedChange={(checked) => updateTx(tx.id, { isTransfer: checked })}
                        />
                        {linkInfo && (
                          <Badge
                            variant="outline"
                            onMouseEnter={() => setHoveredPair(linkInfo.pairIndex)}
                            onMouseLeave={() => setHoveredPair(null)}
                            onClick={() =>
                              setHoveredPair((p) => (p === linkInfo.pairIndex ? null : linkInfo.pairIndex))
                            }
                            title={`Paired with ${linkInfo.peerAccountName} on ${linkInfo.peerDate}`}
                            className="cursor-pointer border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 text-[10px] gap-1 whitespace-nowrap"
                          >
                            <ArrowRightLeft className="h-2.5 w-2.5" />
                            #{linkInfo.pairIndex} {linkInfo.direction === "out" ? "→" : "←"}{" "}
                            {linkInfo.peerAccountName}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap text-xs">
                      <div className={`font-semibold tabular-nums ${tx.amount >= 0 ? "text-emerald-600 dark:text-emerald-400" : ""}`}>
                        {formatNative(tx.amount, tx.currency, { showSign: true })}
                      </div>
                      {tx.currency !== displayCurrency && (
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          ≈ {formatConverted(tx.amount, tx.currency, { showSign: true })}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setPendingDelete({
                            kind: "tx",
                            id: tx.id,
                            label: tx.merchant,
                          })
                        }
                        aria-label={`Delete transaction ${tx.merchant}`}
                        className="h-7 w-7 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>

          {sortedTxs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center gap-3">
                <span className="tabular-nums">
                  Showing {pageStart + 1}–{Math.min(pageStart + pageSize, sortedTxs.length)} of{" "}
                  {sortedTxs.length}
                </span>
                <label className="inline-flex items-center gap-1.5">
                  <span>Rows</span>
                  <NativeSelect
                    aria-label="Rows per page"
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    className="h-7 w-auto px-2 text-xs tabular-nums"
                  >
                    {PAGE_SIZE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              </div>

              {totalPages > 1 && (
                <nav aria-label="Transactions pagination" className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={safePage <= 1}
                    onClick={() => goToPage(1)}
                    aria-label="First page"
                    className="h-7 w-7"
                  >
                    <ChevronsLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={safePage <= 1}
                    onClick={() => goToPage(safePage - 1)}
                    aria-label="Previous page"
                    className="h-7 w-7"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>

                  {visiblePages.map((item, idx) =>
                    item === "ellipsis" ? (
                      <span key={`ellipsis-${idx}`} className="px-1.5 select-none">
                        …
                      </span>
                    ) : (
                      <Button
                        key={item}
                        type="button"
                        variant={item === safePage ? "default" : "ghost"}
                        size="sm"
                        aria-current={item === safePage ? "page" : undefined}
                        onClick={() => goToPage(item)}
                        className="h-7 min-w-7 px-2 text-xs tabular-nums"
                      >
                        {item}
                      </Button>
                    )
                  )}

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={safePage >= totalPages}
                    onClick={() => goToPage(safePage + 1)}
                    aria-label="Next page"
                    className="h-7 w-7"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={safePage >= totalPages}
                    onClick={() => goToPage(totalPages)}
                    aria-label="Last page"
                    className="h-7 w-7"
                  >
                    <ChevronsRight className="h-3.5 w-3.5" />
                  </Button>
                </nav>
              )}
            </div>
          )}
        </Card>
      </div>

      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Transaction</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddTx} className="space-y-3">
            <NativeSelect
              value={newAccId}
              onChange={(e) => setNewAccId(Number(e.target.value))}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            </NativeSelect>
            <Input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} required />
            <Input
              value={newMerchant}
              onChange={(e) => setNewMerchant(e.target.value)}
              placeholder="Merchant (e.g. Supermarket, Cafe, Utility)"
              required
            />
            <Input
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              placeholder="Amount (negative for expense, e.g. -145.50)"
              required
            />
            <NativeSelect
              value={newCatId}
              onChange={(e) => setNewCatId(e.target.value)}
            >
              <option value="">Auto-categorize</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
            <Input
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Description (optional)"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>
                Cancel
              </Button>
              <Button type="submit" className="font-semibold">
                Save
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <TransactionInterviewModal
        open={interviewOpen}
        onOpenChange={setInterviewOpen}
        onCompleted={load}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={pendingDelete?.kind === "rule" ? "Delete Categorization Rule?" : "Delete Transaction?"}
        description={
          pendingDelete?.kind === "rule"
            ? `Remove rule "${pendingDelete.label}"? Existing categorized transactions keep their categories.`
            : `Permanently delete transaction "${pendingDelete?.label ?? ""}"?`
        }
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!pendingDelete) return;
          if (pendingDelete.kind === "rule") {
            await deleteRule(pendingDelete.id);
          } else {
            await deleteTx(pendingDelete.id);
          }
        }}
      />
    </AppShell>
  );
}
