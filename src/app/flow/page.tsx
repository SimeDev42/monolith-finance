"use client";

import React, { useEffect, useState, useCallback } from "react";
import { SlidersHorizontal, RotateCcw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useCurrency } from "@/components/CurrencyContext";
import { MoneyFlowSankey, type MoneyFlowValues } from "@/components/MoneyFlowSankey";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

interface FlowResponse {
  month: string;
  config: FlowConfig;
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
    }
  }, [displayCurrency, month]);

  useEffect(() => {
    load();
  }, [load]);

  const toNullableNum = (v: string) => (v.trim() === "" ? null : Number(v));

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    await fetch("/api/flow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        investPct: Number(investPct) || 0,
        cushionPct: Number(cushionPct) || 0,
        groceriesDkk: Number(groceriesDkk) || 0,
        workOverrideDkk: toNullableNum(workOverride),
        suOverrideDkk: toNullableNum(suOverride),
        fixedOverrideDkk: toNullableNum(fixedOverride),
        electricityOverrideDkk: toNullableNum(elecOverride),
        subscriptionsOverrideDkk: toNullableNum(subsOverride),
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
        investPct: 15,
        cushionPct: 10,
        groceriesDkk: 2500,
        workOverrideDkk: null,
        suOverrideDkk: null,
        fixedOverrideDkk: null,
        electricityOverrideDkk: null,
        subscriptionsOverrideDkk: null,
      }),
    });
    load();
  }

  return (
    <AppShell
      title="Money Flow"
      subtitle="Visualizing how your monthly Work & SU income splits into investments, cushion fund, fixed bills, and guilt-free spending"
      onSynced={load}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Label htmlFor="flow-month" className="text-xs text-muted-foreground">
                Month:
              </Label>
              <Input
                id="flow-month"
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="w-40 h-9"
              />
            </div>

            <div className="inline-flex rounded-lg bg-muted p-0.5 border border-border">
              {(["planned", "actual"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    mode === m
                      ? "bg-emerald-500 text-slate-950 shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {m === "planned" ? "Planned Split (15/10/75)" : "Actual Flow"}
                </button>
              ))}
            </div>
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
              <CardTitle className="text-sm">Flow Rules & Optional Overrides (DKK)</CardTitle>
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
                  <Label className="text-xs">Food & Groceries (DKK)</Label>
                  <Input type="number" value={groceriesDkk} onChange={(e) => setGroceriesDkk(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Work Override (DKK)</Label>
                  <Input type="number" value={workOverride} onChange={(e) => setWorkOverride(e.target.value)} placeholder="Auto" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">SU Override (DKK)</Label>
                  <Input type="number" value={suOverride} onChange={(e) => setSuOverride(e.target.value)} placeholder="Auto" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Fixed Spendings (DKK)</Label>
                  <Input type="number" value={fixedOverride} onChange={(e) => setFixedOverride(e.target.value)} placeholder="Auto" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Electricity (DKK)</Label>
                  <Input type="number" value={elecOverride} onChange={(e) => setElecOverride(e.target.value)} placeholder="Auto" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Subscriptions (DKK)</Label>
                  <Input type="number" value={subsOverride} onChange={(e) => setSubsOverride(e.target.value)} placeholder="Auto" />
                </div>
                <div className="col-span-2 sm:col-span-4 flex justify-end gap-2 pt-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setShowConfig(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold">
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
                    No income recorded for {data.month} yet. Sync your bank, add income transactions, or set temporary Work/SU overrides above to preview your flow.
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

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs">Investments ({data.config.investPct}%)</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold tabular-nums text-emerald-400">
                    {formatNative(data.flow.investMinor, displayCurrency)}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs">Cushion Fund ({data.config.cushionPct}%)</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold tabular-nums text-cyan-400">
                    {formatNative(data.flow.cushionMinor, displayCurrency)}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs">Food & Groceries</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold tabular-nums text-amber-400">
                    {formatNative(data.flow.groceriesPlannedMinor, displayCurrency)}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Actual spent: {formatNative(data.flow.groceriesActualMinor, displayCurrency)}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs">Guilt-Free Account</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold tabular-nums text-emerald-300">
                    {formatNative(data.flow.guiltFreeMinor, displayCurrency)}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Remaining after all allocations</p>
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
