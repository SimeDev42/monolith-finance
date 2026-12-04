"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Plus, Target, Trash2 } from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useCurrency } from "@/components/CurrencyContext";
import { SUPPORTED_CURRENCIES, type CurrencyCode } from "@/lib/finance/currency";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Progress } from "@/components/ui/progress";

interface GoalRow {
  id: number;
  name: string;
  type: "savings" | "debt_payoff";
  targetAmount: number;
  currentAmount: number;
  currency: CurrencyCode;
  targetDate: string | null;
}

export default function GoalsPage() {
  const { displayCurrency, formatNative } = useCurrency();
  const [goals, setGoals] = useState<GoalRow[]>([]);

  const [name, setName] = useState("");
  const [type, setType] = useState<GoalRow["type"]>("savings");
  const [targetMajor, setTargetMajor] = useState("");
  const [currentMajor, setCurrentMajor] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("EUR");

  const [monthlySave, setMonthlySave] = useState(4000);
  const [annualReturn, setAnnualReturn] = useState(7);
  const [confirmDeleteGoal, setConfirmDeleteGoal] = useState<GoalRow | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/goals");
    if (res.ok) {
      const data = await res.json();
      setGoals(data.goals);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, type, targetMajor, currentMajor: currentMajor || "0", currency }),
    });
    setName("");
    setTargetMajor("");
    setCurrentMajor("");
    load();
  }

  async function handleDelete(id: number) {
    await fetch(`/api/goals?id=${id}`, { method: "DELETE" });
    load();
  }

  const projection = Array.from({ length: 16 }, (_, yr) => {
    const r = annualReturn / 100;
    const futureVal =
      r > 0 ? monthlySave * 12 * (((1 + r) ** yr - 1) / r) : monthlySave * 12 * yr;
    return { year: `Yr ${yr}`, Projected: Math.round(futureVal) };
  });

  return (
    <AppShell
      title="Financial Goals & Forecast"
      subtitle="Track savings milestones and project long-term compound wealth"
      onSynced={load}
    >
      <div className="space-y-6">
        <Card>
          <CardContent className="pt-6">
            <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3">
              <Input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Goal name (e.g. Emergency Fund)"
                className="flex-1 min-w-[180px]"
              />
              <NativeSelect
                value={type}
                onChange={(e) => setType(e.target.value as GoalRow["type"])}
                className="w-auto"
              >
                <option value="savings">Savings</option>
                <option value="debt_payoff">Debt Payoff</option>
              </NativeSelect>
              <Input
                required
                value={currentMajor}
                onChange={(e) => setCurrentMajor(e.target.value)}
                placeholder="Current"
                className="w-28"
              />
              <Input
                required
                value={targetMajor}
                onChange={(e) => setTargetMajor(e.target.value)}
                placeholder="Target"
                className="w-28"
              />
              <NativeSelect
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-auto"
              >
                {SUPPORTED_CURRENCIES.map((curr) => (
                  <option key={curr} value={curr}>
                    {curr}
                  </option>
                ))}
              </NativeSelect>
              <Button type="submit" className="font-semibold gap-1.5">
                <Plus className="h-4 w-4" />
                Add Goal
              </Button>
            </form>
          </CardContent>
        </Card>

        {goals.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-10 text-center space-y-2">
              <Target className="h-7 w-7 mx-auto text-muted-foreground" />
              <div className="text-sm font-medium">No savings or debt goals yet</div>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Add a target above (e.g. Emergency Fund, House Downpayment, or Loan Payoff) to monitor progress alongside the 15-year forecast below.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {goals.map((g) => {
              const pct = g.targetAmount > 0 ? Math.round((g.currentAmount / g.targetAmount) * 100) : 0;
              return (
                <Card key={g.id}>
                  <CardHeader className="flex flex-row items-start justify-between pb-3">
                    <div>
                      <CardTitle className="text-sm">{g.name}</CardTitle>
                      <CardDescription className="text-xs uppercase">{g.type.replace("_", " ")}</CardDescription>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setConfirmDeleteGoal(g)}
                      aria-label={`Delete goal ${g.name}`}
                      className="h-7 w-7 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <Progress value={Math.min(100, pct)} className="h-2.5" />
                    <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                      <span>{formatNative(g.currentAmount, g.currency)}</span>
                      <span>
                        {pct}% of {formatNative(g.targetAmount, g.currency)}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
            <div>
              <CardTitle className="text-sm">15-Year Wealth Projection ({displayCurrency})</CardTitle>
              <CardDescription className="text-xs">
                Adjust monthly savings and expected annual return
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-2">
                <span className="text-muted-foreground">Monthly ({displayCurrency}):</span>
                <Input
                  type="number"
                  value={monthlySave}
                  onChange={(e) => setMonthlySave(Number(e.target.value) || 0)}
                  className="w-24 h-8"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="text-muted-foreground">Return %:</span>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={annualReturn}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setAnnualReturn(
                      Number.isFinite(next) ? Math.max(0, Math.min(50, next)) : 0
                    );
                  }}
                  className="w-20 h-8"
                />
              </label>
            </div>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={projection}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="year" stroke="var(--muted-foreground)" fontSize={11} />
                <YAxis
                  stroke="var(--muted-foreground)"
                  fontSize={11}
                  width={56}
                  tickFormatter={(v: number) =>
                    new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v)
                  }
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--popover)",
                    borderColor: "var(--border)",
                    color: "var(--popover-foreground)",
                    borderRadius: "10px",
                    fontSize: "12px",
                  }}
                />
                <Area type="monotone" dataKey="Projected" stroke="#06b6d4" fill="#06b6d4" fillOpacity={0.2} />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmDeleteGoal !== null}
        onOpenChange={(open) => !open && setConfirmDeleteGoal(null)}
        title="Delete Goal?"
        description={
          confirmDeleteGoal ? `Permanently delete goal "${confirmDeleteGoal.name}"?` : ""
        }
        confirmLabel="Delete Goal"
        onConfirm={async () => {
          if (confirmDeleteGoal) {
            await handleDelete(confirmDeleteGoal.id);
          }
        }}
      />
    </AppShell>
  );
}
