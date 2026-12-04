"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { SlidersHorizontal, RotateCcw, ArrowRight, Landmark, ChevronLeft, ChevronRight } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useCurrency } from "@/components/CurrencyContext";
import { MoneyFlowSankey, type MoneyFlowValues } from "@/components/MoneyFlowSankey";
import type { FlowRole } from "@/lib/finance/account-roles";
import { shiftYearMonth } from "@/lib/finance/period";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface FlowConfig {
  investPct: number;
  cushionPct: number;
  groceriesDkk: number;
  fixedOverrideDkk: number | null;
  electricityOverrideDkk: number | null;
  subscriptionsOverrideDkk: number | null;
  workOverrideDkk: number | null;
  suOverrideDkk: number | null;
}

interface AccountFlowChip {
  id: number;
  name: string;
  institution: string;
  type: string;
  flowRole: FlowRole;
}

interface FlowResponse {
  month: string;
  config: FlowConfig;
  monthActualOverride?: {
    cushionDkk: number | null;
    investDkk: number | null;
  };
  accountsByRole?: Record<FlowRole, AccountFlowChip[]>;
  categoryIds: {
    salary?: number | null;
    su?: number | null;
    rent?: number | null;
    groceries?: number | null;
    subscriptions?: number | null;
  };
  flow: MoneyFlowValues & { groceriesActualMinor: number; otherIncomeMinor?: number };
  actualFlow: MoneyFlowValues & { groceriesActualMinor: number; otherIncomeMinor?: number };
}

export default function MoneyFlowPage() {
  const { displayCurrency, formatNative } = useCurrency();
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<FlowResponse | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [mode, setMode] = useState<"planned" | "actual">("planned");

  // Editable config fields (DKK major units)
  const [investPct, setInvestPct] = useState("15");
  const [cushionPct, setCushionPct] = useState("10");
  const [groceriesDkk, setGroceriesDkk] = useState("2500");
  const [workOverride, setWorkOverride] = useState("");
  const [suOverride, setSuOverride] = useState("");
  const [fixedOverride, setFixedOverride] = useState("");
  const [elecOverride, setElecOverride] = useState("");
  const [subsOverride, setSubsOverride] = useState("");
  const [actualCushionOverride, setActualCushionOverride] = useState("");
  const [actualInvestOverride, setActualInvestOverride] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/flow?currency=${displayCurrency}&month=${month}`);
    if (res.ok) {
      const json: FlowResponse = await res.json();
      setData(json);
      setInvestPct(String(json.config.investPct));
      setCushionPct(String(json.config.cushionPct));
      setGroceriesDkk(String(json.config.groceriesDkk));
      setWorkOverride(json.config.workOverrideDkk !== null ? String(json.config.workOverrideDkk) : "");
      setSuOverride(json.config.suOverrideDkk !== null ? String(json.config.suOverrideDkk) : "");
      setFixedOverride(json.config.fixedOverrideDkk !== null ? String(json.config.fixedOverrideDkk) : "");
      setElecOverride(json.config.electricityOverrideDkk !== null ? String(json.config.electricityOverrideDkk) : "");
      setSubsOverride(json.config.subscriptionsOverrideDkk !== null ? String(json.config.subscriptionsOverrideDkk) : "");
      setActualCushionOverride(
        json.monthActualOverride?.cushionDkk !== null && json.monthActualOverride?.cushionDkk !== undefined
          ? String(json.monthActualOverride.cushionDkk)
          : ""
      );
      setActualInvestOverride(
        json.monthActualOverride?.investDkk !== null && json.monthActualOverride?.investDkk !== undefined
          ? String(json.monthActualOverride.investDkk)
          : ""
      );
    }
  }, [displayCurrency, month]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const toNullableNum = (v: string) => (v.trim() === "" ? null : Number(v));

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    await fetch("/api/flow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        overrideCurrency: displayCurrency,
        investPct: Number(investPct) || 0,
        cushionPct: Number(cushionPct) || 0,
        groceriesDkk: Number(groceriesDkk) || 0,
        workOverrideDkk: toNullableNum(workOverride),
        suOverrideDkk: toNullableNum(suOverride),
        fixedOverrideDkk: toNullableNum(fixedOverride),
        electricityOverrideDkk: toNullableNum(elecOverride),
        subscriptionsOverrideDkk: toNullableNum(subsOverride),
        month,
        actualCushionOverrideDkk: toNullableNum(actualCushionOverride),
        actualInvestOverrideDkk: toNullableNum(actualInvestOverride),
      }),
    });
    setShowConfig(false);
    load();
  }

  async function resetOverrides() {
    await fetch("/api/flow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        overrideCurrency: displayCurrency,
        investPct: 15,
        cushionPct: 10,
        groceriesDkk: 350,
        workOverrideDkk: null,
        suOverrideDkk: null,
        fixedOverrideDkk: null,
        electricityOverrideDkk: null,
        subscriptionsOverrideDkk: null,
        month,
        resetMonthOverrides: true,
      }),
    });
    load();
  }

  const periodLabel = new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <AppShell
      title="Money Flow"
      subtitle="Visualizing how your monthly income splits into investments, cushion fund, fixed bills, and guilt-free spending"
      onSynced={load}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-card p-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label="Previous month"
                onClick={() => setMonth((m) => shiftYearMonth(m, -1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="px-3 text-xs font-semibold min-w-[90px] text-center">
                {periodLabel}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label="Next month"
                onClick={() => setMonth((m) => shiftYearMonth(m, 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>

            <div className="inline-flex rounded-lg bg-muted p-0.5 border border-border">
              {(["planned", "actual"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    mode === m
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {m === "planned"
                    ? `Planned Split (${
                        data
                          ? `${data.config.investPct}/${data.config.cushionPct}/${Math.max(
                              0,
                              100 - data.config.investPct - data.config.cushionPct
                            )}`
                          : "15/10/75"
                      })`
                    : "Actual Flow"}
                </button>
              ))}
            </div>

            {data?.monthActualOverride &&
              (data.monthActualOverride.cushionDkk !== null ||
                data.monthActualOverride.investDkk !== null) && (
                <Badge
                  variant="outline"
                  className="text-[11px] bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/30"
                >
                  Manual actual override active for {data.month}
                </Badge>
              )}
          </div>

          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowConfig(!showConfig)} className="gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Adjust Split & Overrides
            </Button>
            <Button variant="ghost" size="sm" onClick={resetOverrides} className="gap-1.5 text-muted-foreground">
              <RotateCcw className="h-3.5 w-3.5" />
              Reset to Live Data
            </Button>
          </div>
        </div>

        {showConfig && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Flow Rules &amp; Optional Overrides ({displayCurrency})</CardTitle>
              <CardDescription className="text-xs">
                Leave any override blank to use live transactions from the selected month.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveConfig} className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Investments %</Label>
                  <Input type="number" value={investPct} onChange={(e) => setInvestPct(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Cushion Fund %</Label>
                  <Input type="number" value={cushionPct} onChange={(e) => setCushionPct(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Food &amp; Groceries ({displayCurrency})</Label>
                  <Input type="number" value={groceriesDkk} onChange={(e) => setGroceriesDkk(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Salary / Work ({displayCurrency})</Label>
                  <Input type="number" value={workOverride} onChange={(e) => setWorkOverride(e.target.value)} placeholder="Auto" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Grants &amp; Benefits ({displayCurrency})</Label>
                  <Input type="number" value={suOverride} onChange={(e) => setSuOverride(e.target.value)} placeholder="Auto" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Fixed Spendings ({displayCurrency})</Label>
                  <Input type="number" value={fixedOverride} onChange={(e) => setFixedOverride(e.target.value)} placeholder="Auto" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Electricity ({displayCurrency})</Label>
                  <Input type="number" value={elecOverride} onChange={(e) => setElecOverride(e.target.value)} placeholder="Auto" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Subscriptions ({displayCurrency})</Label>
                  <Input type="number" value={subsOverride} onChange={(e) => setSubsOverride(e.target.value)} placeholder="Auto" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Actual Cushion ({month}, {displayCurrency})</Label>
                  <Input
                    type="number"
                    value={actualCushionOverride}
                    onChange={(e) => setActualCushionOverride(e.target.value)}
                    placeholder="Auto (this month only)"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Actual Investments ({month}, {displayCurrency})</Label>
                  <Input
                    type="number"
                    value={actualInvestOverride}
                    onChange={(e) => setActualInvestOverride(e.target.value)}
                    placeholder="Auto (this month only)"
                  />
                </div>
                <div className="col-span-2 sm:col-span-4 flex justify-end gap-2 pt-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setShowConfig(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" className="font-semibold">
                    Save Flow Rules
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {data && (
          <>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">
                  Income → Allocation → Spending Flow ({data.month})
                </CardTitle>
                <CardDescription className="text-xs">
                  Hover any node or ribbon for details · Click any node to view its transactions
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.flow.totalIncome === 0 ? (
                  <div className="py-12 text-center text-xs text-muted-foreground">
                    No income recorded for {data.month} yet. Sync your bank, add income transactions, or set temporary overrides above to preview your flow.
                  </div>
                ) : (
                  <MoneyFlowSankey
                    flow={mode === "planned" ? data.flow : data.actualFlow}
                    displayCurrency={displayCurrency}
                    investPct={data.config.investPct}
                    cushionPct={data.config.cushionPct}
                    mode={mode}
                    month={data.month}
                    categoryIds={data.categoryIds}
                  />
                )}
              </CardContent>
            </Card>

            {data.accountsByRole && (
              <Card>
                <CardHeader className="py-3 pb-2.5 flex flex-row items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Landmark className="h-4 w-4 text-muted-foreground" />
                    <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Accounts in Flow
                    </CardTitle>
                  </div>
                  <Link
                    href="/accounts"
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    Manage Accounts
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </CardHeader>
                <CardContent className="pt-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {(
                    [
                      {
                        role: "operating" as FlowRole,
                        title: "Operating",
                        dotClass: "bg-emerald-400",
                        badgeClass:
                          "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
                        emptyText: "No operating accounts",
                      },
                      {
                        role: "cushion" as FlowRole,
                        title: "Cushion Fund (Net Inflows)",
                        dotClass: "bg-cyan-400",
                        badgeClass:
                          "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/30",
                        emptyText: "None assigned — set role on Accounts",
                      },
                      {
                        role: "investment" as FlowRole,
                        title: "Investments (Net Inflows)",
                        dotClass: "bg-violet-400",
                        badgeClass:
                          "bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30",
                        emptyText: "None assigned",
                      },
                      {
                        role: "excluded" as FlowRole,
                        title: "Excluded from Flow",
                        dotClass: "bg-muted-foreground/50",
                        badgeClass: "bg-muted text-muted-foreground border-border",
                        emptyText: "None excluded",
                      },
                    ] as const
                  ).map((group) => {
                    const list = data.accountsByRole?.[group.role] || [];
                    return (
                      <div
                        key={group.role}
                        className="rounded-lg bg-muted/35 p-3 space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                          <span className={`h-2 w-2 rounded-full ${group.dotClass}`} />
                          <span>{group.title}</span>
                        </div>
                        {list.length === 0 ? (
                          <div className="text-[11px] text-muted-foreground/75 italic">
                            {group.emptyText}
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {list.map((acc) => (
                              <Badge
                                key={acc.id}
                                variant="outline"
                                className={`text-[10px] font-normal ${group.badgeClass}`}
                              >
                                {acc.name} · {acc.type}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}

            {(() => {
              const activeFlow = mode === "planned" ? data.flow : data.actualFlow;
              const actualInvPct =
                activeFlow.totalIncome > 0
                  ? Math.round((activeFlow.investMinor / activeFlow.totalIncome) * 100)
                  : 0;
              const actualCushPct =
                activeFlow.totalIncome > 0
                  ? Math.round((activeFlow.cushionMinor / activeFlow.totalIncome) * 100)
                  : 0;
              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <Card>
                    <CardHeader className="pb-2">
                      <CardDescription className="text-xs">
                        Investments ({mode === "planned" ? `${data.config.investPct}%` : `${actualInvPct}% actual`})
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatNative(activeFlow.investMinor, displayCurrency)}
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2">
                      <CardDescription className="text-xs">
                        Cushion Fund ({mode === "planned" ? `${data.config.cushionPct}%` : `${actualCushPct}% actual`})
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold tabular-nums text-cyan-600 dark:text-cyan-400">
                        {formatNative(activeFlow.cushionMinor, displayCurrency)}
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2">
                      <CardDescription className="text-xs">Food & Groceries</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                        {formatNative(activeFlow.groceriesPlannedMinor, displayCurrency)}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                        Actual spent: {formatNative(activeFlow.groceriesActualMinor, displayCurrency)}
                      </p>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2">
                      <CardDescription className="text-xs">Guilt-Free Account</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                        {formatNative(activeFlow.guiltFreeMinor, displayCurrency)}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">Remaining after all allocations</p>
                    </CardContent>
                  </Card>
                </div>
              );
            })()}
          </>
        )}
      </div>
    </AppShell>
  );
}
