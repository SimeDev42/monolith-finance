"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { Trash2, Plus, Tags, PiggyBank } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useCurrency } from "@/components/CurrencyContext";
import { SUPPORTED_CURRENCIES, type CurrencyCode } from "@/lib/finance/currency";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";

interface BudgetItem {
  id: number;
  categoryId: number;
  categoryName: string;
  categoryColor: string;
  budgetGroup: "needs" | "wants" | "savings";
  rolloverEnabled?: boolean;
  baseLimit?: number;
  rolloverAmount?: number;
  spent: number;
  limit: number;
  pct: number;
}

export default function BudgetsPage() {
  const { displayCurrency, formatNative } = useCurrency();
  const [budgets, setBudgets] = useState<BudgetItem[]>([]);
  const [categories, setCategories] = useState<{ id: number; name: string }[]>([]);
  const [groupTotals, setGroupTotals] = useState({ needs: 0, wants: 0, savings: 0 });
  const [monthIncome, setMonthIncome] = useState(0);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [suggestions, setSuggestions] = useState<
    { categoryId: number; categoryName: string; suggestedLimitMinor: number }[]
  >([]);

  const [catId, setCatId] = useState<number>(0);
  const [limitMajor, setLimitMajor] = useState("");
  const [limitCurr, setLimitCurr] = useState<CurrencyCode>("EUR");
  const [rolloverEnabled, setRolloverEnabled] = useState(false);
  const limitInputRef = useRef<HTMLInputElement>(null);

  const [pendingDelete, setPendingDelete] = useState<{
    id: number;
    label: string;
  } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/budgets?currency=${displayCurrency}&month=${month}`);
    if (res.ok) {
      const data = await res.json();
      setBudgets(data.budgets);
      setCategories(data.categories);
      setGroupTotals(data.groupTotals);
      setMonthIncome(data.monthIncome);
      setSuggestions(data.budgetSuggestions || []);
      setCatId((prev) => prev || data.categories[0]?.id || 0);
    }
  }, [displayCurrency, month]);

  async function applySuggestion(s: { categoryId: number; suggestedLimitMinor: number }) {
    await fetch("/api/budgets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        categoryId: s.categoryId,
        monthlyLimitMajor: (s.suggestedLimitMinor / 100).toFixed(2),
        currency: displayCurrency,
      }),
    });
    load();
  }

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await fetch("/api/budgets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        categoryId: catId,
        monthlyLimitMajor: limitMajor,
        currency: limitCurr,
        rolloverEnabled,
      }),
    });
    setLimitMajor("");
    setRolloverEnabled(false);
    load();
  }

  async function handleDelete(id: number) {
    await fetch(`/api/budgets?id=${id}`, { method: "DELETE" });
    load();
  }

  const totalSpent = groupTotals.needs + groupTotals.wants + groupTotals.savings;

  return (
    <AppShell
      title="Budgets & 50/30/20 Plan"
      subtitle="Monthly category limits and Needs / Wants / Savings breakdown"
      onSynced={load}
    >
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Label className="text-xs text-muted-foreground">Month:</Label>
            <Input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-40 h-9"
            />
          </div>
        </div>

        {suggestions.length > 0 && (
          <Card className="border-cyan-500/30 bg-cyan-500/5">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Smart Budget Suggestions</CardTitle>
              <CardDescription className="text-xs">
                Based on your median historical monthly spending
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <Button
                  key={s.categoryId}
                  variant="secondary"
                  size="sm"
                  onClick={() => applySuggestion(s)}
                  className="text-xs gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  {s.categoryName}: {formatNative(s.suggestedLimitMinor, displayCurrency)}
                </Button>
              ))}
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { label: "Needs (Target 50%)", value: groupTotals.needs, color: "text-indigo-600 dark:text-indigo-400" },
            { label: "Wants (Target 30%)", value: groupTotals.wants, color: "text-pink-600 dark:text-pink-400" },
            {
              label: "Savings & Investing (Target 20%)",
              value: Math.max(0, monthIncome - totalSpent) + groupTotals.savings,
              color: "text-emerald-600 dark:text-emerald-400",
            },
          ].map((g) => {
            const pct = monthIncome > 0 ? Math.round((g.value / monthIncome) * 100) : 0;
            return (
              <Card key={g.label}>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs">{g.label}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className={`text-2xl font-bold tabular-nums ${g.color}`}>
                    {formatNative(g.value, displayCurrency)}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">{pct}% of monthly income</p>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <Card>
          <CardContent className="pt-6">
            <form onSubmit={handleSave} className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Category</Label>
                <NativeSelect value={catId} onChange={(e) => setCatId(Number(e.target.value))} className="w-auto">
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Monthly Limit</Label>
                <Input
                  ref={limitInputRef}
                  required
                  value={limitMajor}
                  onChange={(e) => setLimitMajor(e.target.value)}
                  placeholder="2500"
                  className="w-36"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Currency</Label>
                <NativeSelect
                  value={limitCurr}
                  onChange={(e) => setLimitCurr(e.target.value as CurrencyCode)}
                  className="w-auto"
                >
                  {SUPPORTED_CURRENCIES.map((curr) => (
                    <option key={curr} value={curr}>
                      {curr}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <label className="flex items-center gap-2 h-9 px-2 text-xs text-muted-foreground cursor-pointer">
                <Switch
                  checked={rolloverEnabled}
                  onCheckedChange={setRolloverEnabled}
                  aria-label="Enable unspent rollover"
                />
                <span>Rollover unspent</span>
              </label>
              <Button type="submit" className="font-semibold gap-1.5">
                <Plus className="h-4 w-4" />
                Save Budget
              </Button>
              <Link
                href="/categories"
                className={buttonVariants({ variant: "outline", className: "gap-1.5 ml-auto" })}
              >
                <Tags className="h-4 w-4" />
                Manage Categories
              </Link>
            </form>
          </CardContent>
        </Card>

        {budgets.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-12 text-center space-y-3">
              <PiggyBank className="h-8 w-8 mx-auto text-muted-foreground" />
              <div className="text-sm font-medium">No monthly budgets configured yet</div>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Set a spending limit per category above to track your monthly burn rate against the 50/30/20 plan.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => limitInputRef.current?.focus()}
              >
                Create your first budget
              </Button>
            </CardContent>
          </Card>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {budgets.map((b) => (
            <Card key={b.id}>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div>
                  <CardTitle className="text-sm">{b.categoryName}</CardTitle>
                  <CardDescription className="text-xs uppercase flex flex-wrap items-center gap-2 mt-0.5">
                    <span>{b.budgetGroup}</span>
                    {(b.rolloverAmount ?? 0) > 0 ? (
                      <Badge
                        variant="outline"
                        className="text-[10px] normal-case bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                      >
                        +{formatNative(b.rolloverAmount!, displayCurrency)} rollover
                      </Badge>
                    ) : b.rolloverEnabled ? (
                      <Badge variant="outline" className="text-[10px] normal-case">
                        Rollover on
                      </Badge>
                    ) : null}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={b.pct >= 100 ? "destructive" : "secondary"} className="tabular-nums">
                    {b.pct}%
                  </Badge>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() =>
                      setPendingDelete({
                        id: b.id,
                        label: b.categoryName,
                      })
                    }
                    aria-label={`Delete budget for ${b.categoryName}`}
                    className="h-8 w-8 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                <Progress value={Math.min(100, b.pct)} className="h-2.5" />
                <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                  <span>Spent: {formatNative(b.spent, displayCurrency)}</span>
                  <span>Limit: {formatNative(b.limit, displayCurrency)}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        )}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title="Delete Budget?"
        description={`Remove monthly budget for "${pendingDelete?.label ?? ""}"?`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (pendingDelete) {
            await handleDelete(pendingDelete.id);
          }
        }}
      />
    </AppShell>
  );
}
