"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import {
  ArrowUpRight,
  ArrowDownRight,
  Wallet,
  PiggyBank,
  Calendar,
  Target,
  Landmark,
  ArrowRight,
  Sparkles,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useCurrency } from "@/components/CurrencyContext";
import { TransactionInterviewModal } from "@/components/TransactionInterviewModal";
import type { CurrencyCode } from "@/lib/finance/currency";
import { shiftYearMonth } from "@/lib/finance/period";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

interface OverviewData {
  selectedMonth: string;
  netWorth: { assets: number; liabilities: number; netWorth: number };
  cashFlow30d: { income: number; expenses: number; netSavings: number; savingsRate: number };
  mom: { prevMonth: string; incomeDeltaPct: number | null; expenseDeltaPct: number | null } | null;
  incomeBySource: { categoryId: number | null; name: string; color: string; total: number; pctOfIncome: number }[];
  dataHealth: { totalTxs: number; categorizedTxs: number; needsInputCount: number; pctCategorized: number };
  monthlyCashFlow: { month: string; income: number; expenses: number }[];
  categoryBreakdown: {
    categoryId: number;
    name: string;
    color: string;
    total: number;
    pctOfSpending: number;
    pctOfIncome: number;
    deltaVsAvgPct: number | null;
  }[];
  budgetProgress: {
    id: number;
    categoryName: string;
    categoryColor: string;
    spent: number;
    limit: number;
    pct: number;
  }[];
  netWorthHistory: { date: string; assets: number; liabilities: number; netWorth: number }[];
  accounts: { id: number }[];
  recentTransactions: {
    id: number;
    merchant: string;
    bookingDate: string;
    amount: number;
    currency: CurrencyCode;
    status: string;
    isTransfer: boolean;
  }[];
  upcomingRecurring: {
    id: number;
    name: string;
    amount: number;
    currency: CurrencyCode;
    nextDueDate: string;
    type: string;
  }[];
  goals: {
    id: number;
    name: string;
    targetAmount: number;
    currentAmount: number;
    currency: CurrencyCode;
  }[];
  insights?: {
    roundupsMonthMinor: number;
    insights: { id: string; severity: "info" | "warning" | "positive"; title: string; detail: string }[];
  };
}

export default function OverviewPage() {
  const { displayCurrency, formatNative, formatConverted } = useCurrency();
  const [selectedMonth, setSelectedMonth] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [interviewOpen, setInterviewOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/overview?currency=${displayCurrency}&month=${selectedMonth}`);
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [displayCurrency, selectedMonth]);

  useEffect(() => {
    load();
  }, [load]);

  const nwChartData = (data?.netWorthHistory || []).map((p) => ({
    date: p.date.slice(5),
    NetWorth: Math.round(p.netWorth / 100),
    Assets: Math.round(p.assets / 100),
  }));

  const cfChartData = (data?.monthlyCashFlow || []).map((m) => ({
    month: m.month,
    Income: Math.round(m.income / 100),
    Expenses: Math.round(m.expenses / 100),
  }));

  const periodLabel =
    selectedMonth === "all"
      ? "All Time"
      : new Date(`${selectedMonth}-01T00:00:00Z`).toLocaleDateString("en-US", {
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        });

  return (
    <AppShell
      title="Financial Overview"
      subtitle={`Normalized to ${displayCurrency} · Denmark & Italy accounts`}
      onSynced={load}
    >
      {loading && !data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Skeleton className="h-72 rounded-xl" />
            <Skeleton className="h-72 rounded-xl" />
          </div>
        </div>
      ) : data ? (
        <div className="space-y-6">
          {/* Global Month Switcher & Data Health CTA */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-card p-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() =>
                  setSelectedMonth((m) =>
                    shiftYearMonth(m === "all" ? new Date().toISOString().slice(0, 7) : m, -1)
                  )
                }
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="px-3 text-xs font-semibold min-w-[90px] text-center">{periodLabel}</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() =>
                  setSelectedMonth((m) =>
                    shiftYearMonth(m === "all" ? new Date().toISOString().slice(0, 7) : m, 1)
                  )
                }
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                variant={selectedMonth === "all" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 text-xs px-2.5"
                onClick={() =>
                  setSelectedMonth((m) =>
                    m === "all" ? new Date().toISOString().slice(0, 7) : "all"
                  )
                }
              >
                All Time
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Badge variant="outline" className="text-xs font-normal py-1 px-2.5">
                {data.dataHealth.pctCategorized}% categorized
                {data.dataHealth.needsInputCount > 0
                  ? ` · ${data.dataHealth.needsInputCount} need input`
                  : ""}
              </Badge>
              <Button
                size="sm"
                onClick={() => setInterviewOpen(true)}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Deep Analyze & Interview
                {data.dataHealth.needsInputCount > 0 ? ` (${data.dataHealth.needsInputCount})` : ""}
              </Button>
            </div>
          </div>

          {/* Empty State Onboarding */}
          {data.accounts.length === 0 && (
            <Card className="border-emerald-500/30 bg-emerald-500/5">
              <CardContent className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-xl bg-emerald-500/15 flex items-center justify-center text-emerald-400 shrink-0">
                    <Landmark className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-semibold text-sm">Welcome to NordicLedger</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Connect your Danish or Italian bank via Enable Banking, or add an account and import a CSV to populate your dashboard.
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Link
                    href="/accounts"
                    className={buttonVariants({ size: "sm", className: "bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold" })}
                  >
                    Connect Bank <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </Link>
                  <Link href="/transactions" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Import CSV
                  </Link>
                </div>
              </CardContent>
            </Card>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardDescription className="text-xs font-medium">Total Net Worth</CardDescription>
                <Wallet className="h-4 w-4 text-emerald-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums">
                  {formatNative(data.netWorth.netWorth, displayCurrency)}
                </div>
                <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                  Assets {formatNative(data.netWorth.assets, displayCurrency, { compact: true })} · Debt{" "}
                  {formatNative(data.netWorth.liabilities, displayCurrency, { compact: true })}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardDescription className="text-xs font-medium">{periodLabel} Income</CardDescription>
                <ArrowUpRight className="h-4 w-4 text-emerald-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums text-emerald-400">
                  {formatNative(data.cashFlow30d.income, displayCurrency)}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {data.mom?.incomeDeltaPct !== null && data.mom?.incomeDeltaPct !== undefined
                    ? `${data.mom.incomeDeltaPct >= 0 ? "+" : ""}${data.mom.incomeDeltaPct}% vs ${data.mom.prevMonth}`
                    : "Excludes internal transfers"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardDescription className="text-xs font-medium">{periodLabel} Expenses</CardDescription>
                <ArrowDownRight className="h-4 w-4 text-rose-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums text-rose-400">
                  {formatNative(data.cashFlow30d.expenses, displayCurrency)}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {data.mom?.expenseDeltaPct !== null && data.mom?.expenseDeltaPct !== undefined
                    ? `${data.mom.expenseDeltaPct >= 0 ? "+" : ""}${data.mom.expenseDeltaPct}% vs ${data.mom.prevMonth}`
                    : "Across DK & IT accounts"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardDescription className="text-xs font-medium">{periodLabel} Savings Rate</CardDescription>
                <PiggyBank className="h-4 w-4 text-cyan-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums text-cyan-400">
                  {data.cashFlow30d.savingsRate}%
                </div>
                <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                  Net saved: {formatNative(data.cashFlow30d.netSavings, displayCurrency)}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Where Money Came From vs. Where Money Went */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div>
                  <CardTitle className="text-sm font-semibold">Where Your Money Came From</CardTitle>
                  <CardDescription className="text-xs">Income sources for {periodLabel}</CardDescription>
                </div>
                <Link href={`/transactions?month=${selectedMonth}&type=income`} className="text-xs text-emerald-400 hover:underline">
                  View inflows →
                </Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.incomeBySource.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4">No income recorded for {periodLabel}.</p>
                ) : (
                  data.incomeBySource.map((src) => (
                    <div key={src.name} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: src.color }} />
                          {src.name}
                        </span>
                        <span className="tabular-nums">
                          {formatNative(src.total, displayCurrency)} ({src.pctOfIncome}%)
                        </span>
                      </div>
                      <Progress value={src.pctOfIncome} className="h-2" />
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div>
                  <CardTitle className="text-sm font-semibold">Where Your Money Went</CardTitle>
                  <CardDescription className="text-xs">Category breakdown & 3-mo delta for {periodLabel}</CardDescription>
                </div>
                <Link href={`/transactions?month=${selectedMonth}&type=expense`} className="text-xs text-emerald-400 hover:underline">
                  View outflows →
                </Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4">No expenses recorded for {periodLabel}.</p>
                ) : (
                  data.categoryBreakdown.slice(0, 6).map((cat) => (
                    <Link
                      key={cat.categoryId}
                      href={
                        cat.categoryId > 0
                          ? `/transactions?month=${selectedMonth}&categoryId=${cat.categoryId}`
                          : `/transactions?month=${selectedMonth}&categoryId=uncategorized`
                      }
                      className="block space-y-1 hover:opacity-85 transition-opacity"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: cat.color }} />
                          {cat.name}
                        </span>
                        <span className="tabular-nums flex items-center gap-2">
                          <span>{formatNative(cat.total, displayCurrency)}</span>
                          <span className="text-muted-foreground">({cat.pctOfSpending}%)</span>
                          {cat.deltaVsAvgPct !== null && (
                            <Badge
                              variant={cat.deltaVsAvgPct > 15 ? "destructive" : "secondary"}
                              className="text-[10px] py-0 px-1.5"
                            >
                              {cat.deltaVsAvgPct >= 0 ? "+" : ""}
                              {cat.deltaVsAvgPct}% vs 3m
                            </Badge>
                          )}
                        </span>
                      </div>
                      <Progress value={cat.pctOfSpending} className="h-1.5" />
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          {/* Smart Insights & Revolut Roundups */}
          {data.insights && data.insights.insights.length > 0 && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  Smart Insights
                </CardTitle>
                <Link href="/assistant" className="text-xs text-emerald-400 hover:underline">
                  Ask AI Advisor →
                </Link>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {data.insights.insights.slice(0, 3).map((ins) => (
                  <div
                    key={ins.id}
                    className={`rounded-lg border p-3 text-xs space-y-1 ${
                      ins.severity === "positive"
                        ? "border-emerald-500/30 bg-emerald-500/5"
                        : ins.severity === "warning"
                        ? "border-amber-500/30 bg-amber-500/5"
                        : "border-border bg-muted/40"
                    }`}
                  >
                    <div className="font-semibold">{ins.title}</div>
                    <div className="text-muted-foreground">{ins.detail}</div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-semibold">Net Worth Trend ({displayCurrency})</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                {nwChartData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                    Net worth snapshots will appear here after your first account sync.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={nwChartData}>
                      <defs>
                        <linearGradient id="nwGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0f172a",
                          borderColor: "#334155",
                          borderRadius: "10px",
                          fontSize: "12px",
                        }}
                      />
                      <Area type="monotone" dataKey="NetWorth" stroke="#10b981" strokeWidth={2} fill="url(#nwGrad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-semibold">Monthly Cash Flow ({displayCurrency})</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={cfChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="month" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0f172a",
                        borderColor: "#334155",
                        borderRadius: "10px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="Income" fill="#10b981" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Expenses" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          {/* Middle Widgets */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <CardTitle className="text-sm font-semibold">Budget Health</CardTitle>
                <Link href="/budgets" className="text-xs text-emerald-400 hover:underline">
                  Manage
                </Link>
              </CardHeader>
              <CardContent className="space-y-4">
                {data.budgetProgress.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No budgets configured yet.</p>
                ) : (
                  data.budgetProgress.slice(0, 5).map((b) => (
                    <div key={b.id} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span>{b.categoryName}</span>
                        <span className="tabular-nums text-muted-foreground">
                          {formatNative(b.spent, displayCurrency, { compact: true })} /{" "}
                          {formatNative(b.limit, displayCurrency, { compact: true })}
                        </span>
                      </div>
                      <Progress value={Math.min(100, b.pct)} className="h-2" />
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-cyan-400" />
                  Upcoming Recurring
                </CardTitle>
                <Link href="/recurring" className="text-xs text-emerald-400 hover:underline">
                  View all
                </Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.upcomingRecurring.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No recurring items added yet.</p>
                ) : (
                  data.upcomingRecurring.map((item) => (
                    <div key={item.id} className="flex items-center justify-between text-xs">
                      <div>
                        <div className="font-medium">{item.name}</div>
                        <div className="text-muted-foreground">{item.nextDueDate}</div>
                      </div>
                      <span className={`font-medium tabular-nums ${item.amount >= 0 ? "text-emerald-400" : ""}`}>
                        {formatConverted(item.amount, item.currency, { showSign: true })}
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Target className="h-4 w-4 text-emerald-400" />
                  Goals
                </CardTitle>
                <Link href="/goals" className="text-xs text-emerald-400 hover:underline">
                  Forecast
                </Link>
              </CardHeader>
              <CardContent className="space-y-4">
                {data.goals.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No savings or debt goals yet.</p>
                ) : (
                  data.goals.map((g) => {
                    const pct = g.targetAmount > 0 ? Math.round((g.currentAmount / g.targetAmount) * 100) : 0;
                    return (
                      <div key={g.id} className="space-y-1.5">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium">{g.name}</span>
                          <span className="text-emerald-400 tabular-nums">{pct}%</span>
                        </div>
                        <Progress value={Math.min(100, pct)} className="h-2" />
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          {formatNative(g.currentAmount, g.currency)} / {formatNative(g.targetAmount, g.currency)}
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>
          </div>

          {/* Recent Transactions */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-sm font-semibold">Transactions ({periodLabel})</CardTitle>
              <Link href={`/transactions?month=${selectedMonth}`} className="text-xs text-emerald-400 hover:underline">
                Open Ledger
              </Link>
            </CardHeader>
            <CardContent>
              {data.recentTransactions.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4">No transactions recorded for {periodLabel}.</p>
              ) : (
                <div className="divide-y divide-border">
                  {data.recentTransactions.map((tx) => (
                    <div key={tx.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-medium flex items-center gap-2">
                          {tx.merchant}
                          {tx.status === "pending" && <Badge variant="outline">Pending</Badge>}
                          {tx.isTransfer && <Badge variant="secondary">Transfer</Badge>}
                        </div>
                        <div className="text-muted-foreground">{tx.bookingDate}</div>
                      </div>
                      <div className="text-right">
                        <div className={`font-semibold tabular-nums ${tx.amount >= 0 ? "text-emerald-400" : ""}`}>
                          {formatNative(tx.amount, tx.currency, { showSign: true })}
                        </div>
                        {tx.currency !== displayCurrency && (
                          <div className="text-[11px] text-muted-foreground tabular-nums">
                            ≈ {formatConverted(tx.amount, tx.currency, { showSign: true })}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <TransactionInterviewModal
        open={interviewOpen}
        onOpenChange={setInterviewOpen}
        onCompleted={load}
      />
    </AppShell>
  );
}
