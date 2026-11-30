"use client";

import React, { useEffect, useState, useCallback } from "react";
import Papa from "papaparse";
import { Plus, Upload, Wand2, Search, Trash2, Sparkles, Check, X, Loader2, Split, ArrowRightLeft } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { getEffectiveMonth } from "@/lib/finance/period";
import { normalizeCsvDate } from "@/lib/finance/csv";
import { TransactionInterviewModal } from "@/components/TransactionInterviewModal";
import { AppShell } from "@/components/AppShell";
import { useCurrency } from "@/components/CurrencyContext";
import type { CurrencyCode } from "@/lib/finance/currency";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

export default function TransactionsPage() {
  const { displayCurrency, formatNative, formatConverted } = useCurrency();
  const [txs, setTxs] = useState<TxRow[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [rules, setRules] = useState<RuleRow[]>([]);

  const [q, setQ] = useState("");
  const [filterAccount, setFilterAccount] = useState("");
  const [filterCategory, setFilterCategory] = useState("");
  const [filterMonth, setFilterMonth] = useState("all");
  const [filterType, setFilterType] = useState("all");
  const [interviewOpen, setInterviewOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("month")) setFilterMonth(sp.get("month") || "all");
    if (sp.get("categoryId")) setFilterCategory(sp.get("categoryId") || "");
    if (sp.get("type")) setFilterType(sp.get("type") || "all");
  }, []);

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

  useEffect(() => {
    if (!aiGenerating) {
      setAiProgress(0);
      setAiElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setAiElapsedSec((s) => s + 1);
      setAiProgress((p) => (p < 90 ? Math.min(90, p + Math.max(2, (90 - p) * 0.12)) : p));
    }, 500);
    return () => clearInterval(timer);
  }, [aiGenerating]);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (filterAccount) params.set("accountId", filterAccount);
    if (filterCategory) params.set("categoryId", filterCategory);
    if (filterMonth && filterMonth !== "all") params.set("month", filterMonth);
    if (filterType && filterType !== "all") params.set("type", filterType);

    const [res, sugRes] = await Promise.all([
      fetch(`/api/transactions?${params.toString()}`),
      fetch("/api/ai/review"),
    ]);
    if (res.ok) {
      const data = await res.json();
      setTxs(data.transactions);
      setAccounts(data.accounts);
      setCategories(data.categories);
      setRules(data.rules);
      setTransferLinks(data.transferLinks || {});
      if (!newAccId && data.accounts[0]) setNewAccId(data.accounts[0].id);
      if (!csvAccountId && data.accounts[0]) setCsvAccountId(data.accounts[0].id);
      if (!ruleCatId && data.categories[0]) setRuleCatId(data.categories[0].id);
    }
    if (sugRes.ok) {
      const sData = await sugRes.json();
      setSuggestions(sData.suggestions || []);
    }
  }, [q, filterAccount, filterCategory, filterMonth, filterType, newAccId, csvAccountId, ruleCatId]);

  useEffect(() => {
    load();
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
    const res = await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "detect_transfers" }),
    });
    if (res.ok) {
      const data = await res.json();
      setDetectMsg(`Marked ${data.detectedPairs} transfer pair(s) and ${data.detectedRoundups} Revolut roundup(s).`);
      load();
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
      else setDetectMsg(`AI proposed ${data.generated || 0} transaction cleanup(s) for your review.`);
      load();
    } finally {
      setAiGenerating(false);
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

  const accById = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const catById = Object.fromEntries(categories.map((c) => [c.id, c]));
  const selectCls =
    "h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

  return (
    <AppShell
      title="Transactions Ledger"
      subtitle="Search, categorize, import CSVs, and automate rules across DK & IT accounts"
      onSynced={load}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative min-w-[220px]">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search merchant or notes..."
                className="pl-9"
              />
            </div>
            <select
              value={filterAccount}
              onChange={(e) => setFilterAccount(e.target.value)}
              className={selectCls}
            >
              <option value="">All Accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            </select>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className={selectCls}
            >
              <option value="">All Categories</option>
              <option value="uncategorized">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Input
              type="month"
              value={filterMonth === "all" ? "" : filterMonth}
              onChange={(e) => setFilterMonth(e.target.value || "all")}
              className="w-36 h-9"
              title="Filter by Budget Month"
            />
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className={selectCls}
            >
              <option value="all">All Types</option>
              <option value="income">Income</option>
              <option value="expense">Expenses</option>
              <option value="transfer">Transfers</option>
              <option value="needs_review">Needs Review</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => setInterviewOpen(true)}
              className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold gap-1.5"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Deep Analyze & Interview
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={generateAiSuggestions}
              disabled={aiGenerating}
              className="gap-1.5"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              {aiGenerating ? "Analyzing..." : "AI Quick Cleanup"}
            </Button>
            <Button variant="outline" size="sm" onClick={detectTransfersAndRoundups}>
              Detect Transfers & Roundups
            </Button>
            <Button variant="outline" size="sm" onClick={() => setShowRules(!showRules)} className="gap-1.5">
              <Wand2 className="h-3.5 w-3.5 text-cyan-400" />
              Rules ({rules.length})
            </Button>
            <Button variant="outline" size="sm" onClick={() => setShowCsv(!showCsv)} className="gap-1.5">
              <Upload className="h-3.5 w-3.5 text-emerald-400" />
              Import CSV
            </Button>
            <Button
              size="sm"
              onClick={() => setShowAdd(true)}
              className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Transaction
            </Button>
          </div>
        </div>

        {showCsv && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">CSV Import (columns: date, amount, merchant, description)</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <select
                value={csvAccountId}
                onChange={(e) => setCsvAccountId(Number(e.target.value))}
                className={selectCls}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
              <Input type="file" accept=".csv" onChange={handleCsvFile} className="w-auto text-xs" />
              {csvStatus && <span className="text-xs text-emerald-400">{csvStatus}</span>}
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
                <select
                  value={ruleCatId}
                  onChange={(e) => setRuleCatId(Number(e.target.value))}
                  className={selectCls}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <Button type="submit" size="sm" className="bg-emerald-500 text-slate-950 font-semibold">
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
                        onClick={() => deleteRule(r.id)}
                        className="text-muted-foreground hover:text-rose-400 cursor-pointer"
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
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300 flex items-center justify-between">
            <span>{detectMsg}</span>
            <button onClick={() => setDetectMsg(null)} className="underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {learnBanner && (
          <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs text-cyan-200 flex flex-wrap items-center justify-between gap-2">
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
                <div className="flex items-center gap-2 font-medium text-emerald-300">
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
                <Sparkles className="h-4 w-4 text-emerald-400" />
                AI Review Queue ({suggestions.length} pending your approval)
              </CardTitle>
              <Button
                size="sm"
                onClick={() => handleSuggestionAction("approve_all")}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold h-7 text-xs"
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
                    <div className="text-[11px] text-emerald-400">{s.reason}</div>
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
                    <select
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
                      className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="icon"
                      variant="secondary"
                      onClick={() => handleSuggestionAction("approve", s)}
                      title="Approve & Learn"
                      className="h-8 w-8 text-emerald-400"
                    >
                      <Check className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => handleSuggestionAction("reject", s)}
                      title="Reject"
                      className="h-8 w-8 text-rose-400"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <Card>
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
              {txs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-xs text-muted-foreground">
                    No transactions found. Sync an Enable Banking account, import a CSV, or add a transaction manually.
                  </TableCell>
                </TableRow>
              ) : (
                txs.map((tx) => {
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
                          value={effMonth}
                          onChange={(e) => updateTx(tx.id, { budgetMonth: e.target.value || null })}
                          title={isShifted ? "Auto-shifted to incoming month (paid day 25+)" : "Effective budget month"}
                          className="h-7 rounded border border-input bg-background px-1.5 text-[11px] font-mono"
                        />
                        {tx.amount > 0 && !tx.isTransfer && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => updateTx(tx.id, { splitPreviousMonth: true })}
                            title="Split 50/50 with previous month (e.g. combined Oct+Nov SU)"
                            className="h-7 w-7 text-muted-foreground hover:text-cyan-400"
                          >
                            <Split className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs min-w-[200px] max-w-[260px]">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <input
                          defaultValue={tx.merchant}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val && val !== tx.merchant) updateTx(tx.id, { merchant: val });
                          }}
                          className="block w-full min-w-0 bg-transparent font-medium focus:outline-none focus:bg-muted/50 rounded px-1 -mx-1 truncate"
                        />
                        <input
                          defaultValue={tx.notes || tx.description}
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
                      <select
                        value={tx.categoryId ?? ""}
                        onChange={(e) =>
                          updateTx(tx.id, { categoryId: e.target.value ? Number(e.target.value) : null })
                        }
                        className="h-7 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        <option value="">Uncategorized</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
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
                            className="cursor-pointer border-cyan-500/40 bg-cyan-500/10 text-cyan-300 text-[10px] gap-1 whitespace-nowrap"
                          >
                            <ArrowRightLeft className="h-2.5 w-2.5" />
                            #{linkInfo.pairIndex} {linkInfo.direction === "out" ? "→" : "←"}{" "}
                            {linkInfo.peerAccountName}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap text-xs">
                      <div className={`font-semibold tabular-nums ${tx.amount >= 0 ? "text-emerald-400" : ""}`}>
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
                        onClick={() => deleteTx(tx.id)}
                        className="h-7 w-7 text-muted-foreground hover:text-rose-400"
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
        </Card>
      </div>

      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Transaction</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddTx} className="space-y-3">
            <select
              value={newAccId}
              onChange={(e) => setNewAccId(Number(e.target.value))}
              className={`w-full ${selectCls}`}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            </select>
            <Input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} required />
            <Input
              value={newMerchant}
              onChange={(e) => setNewMerchant(e.target.value)}
              placeholder="Merchant (e.g. Netto, Esselunga)"
              required
            />
            <Input
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              placeholder="Amount (negative for expense, e.g. -145.50)"
              required
            />
            <select
              value={newCatId}
              onChange={(e) => setNewCatId(e.target.value)}
              className={`w-full ${selectCls}`}
            >
              <option value="">Auto-categorize</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Input
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Description (optional)"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>
                Cancel
              </Button>
              <Button type="submit" className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold">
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
    </AppShell>
  );
}
