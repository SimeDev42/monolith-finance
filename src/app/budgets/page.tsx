"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Trash2, Plus, Tags, Check } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useCurrency } from "@/components/CurrencyContext";
import type { CurrencyCode } from "@/lib/finance/currency";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface BudgetItem {
  id: number;
  categoryId: number;
  categoryName: string;
  categoryColor: string;
  budgetGroup: "needs" | "wants" | "savings";
  spent: number;
  limit: number;
  pct: number;
}

interface CategoryRow {
  id: number;
  name: string;
  type: "income" | "expense" | "transfer";
  color: string;
  budgetGroup: "needs" | "wants" | "savings";
}

export default function BudgetsPage() {
  const { displayCurrency, formatNative } = useCurrency();
  const [budgets, setBudgets] = useState<BudgetItem[]>([]);
  const [categories, setCategories] = useState<{ id: number; name: string }[]>([]);
  const [allCategories, setAllCategories] = useState<CategoryRow[]>([]);
  const [groupTotals, setGroupTotals] = useState({ needs: 0, wants: 0, savings: 0 });
  const [monthIncome, setMonthIncome] = useState(0);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [suggestions, setSuggestions] = useState<
    { categoryId: number; categoryName: string; suggestedLimitMinor: number }[]
  >([]);

  const [catId, setCatId] = useState<number>(0);
  const [limitMajor, setLimitMajor] = useState("");
  const [limitCurr, setLimitCurr] = useState<CurrencyCode>("DKK");

  const [showCatModal, setShowCatModal] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatType, setNewCatType] = useState<CategoryRow["type"]>("expense");
  const [newCatGroup, setNewCatGroup] = useState<CategoryRow["budgetGroup"]>("wants");
  const [newCatColor, setNewCatColor] = useState("#10b981");

  const load = useCallback(async () => {
    const [res, catRes] = await Promise.all([
      fetch(`/api/budgets?currency=${displayCurrency}&month=${month}`),
      fetch("/api/categories"),
    ]);
    if (res.ok) {
      const data = await res.json();
      setBudgets(data.budgets);
      setCategories(data.categories);
      setGroupTotals(data.groupTotals);
      setMonthIncome(data.monthIncome);
      setSuggestions(data.budgetSuggestions || []);
      if (!catId && data.categories[0]) setCatId(data.categories[0].id);
    }
    if (catRes.ok) {
      const cData = await catRes.json();
      setAllCategories(cData.categories || []);
    }
  }, [displayCurrency, month, catId]);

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
    load();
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
      }),
    });
    setLimitMajor("");
    load();
  }

  async function handleDelete(id: number) {
    await fetch(`/api/budgets?id=${id}`, { method: "DELETE" });
    load();
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newCatName,
        type: newCatType,
        budgetGroup: newCatGroup,
        color: newCatColor,
      }),
    });
    if (res.ok) {
      setNewCatName("");
      load();
    }
  }

  async function handleUpdateCategory(cat: CategoryRow) {
    await fetch("/api/categories", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: cat.id,
        name: cat.name,
        type: cat.type,
        budgetGroup: cat.budgetGroup,
        color: cat.color,
      }),
    });
    load();
  }

  async function handleDeleteCategory(id: number) {
    await fetch(`/api/categories?id=${id}`, { method: "DELETE" });
    load();
  }

  const totalSpent = groupTotals.needs + groupTotals.wants + groupTotals.savings;
  const selectCls =
    "h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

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
                  <Plus className="h-3.5 w-3.5 text-emerald-400" />
                  {s.categoryName}: {formatNative(s.suggestedLimitMinor, displayCurrency)}
                </Button>
              ))}
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { label: "Needs (Target 50%)", value: groupTotals.needs, color: "text-indigo-400" },
            { label: "Wants (Target 30%)", value: groupTotals.wants, color: "text-pink-400" },
            {
              label: "Savings & Investing (Target 20%)",
              value: Math.max(0, monthIncome - totalSpent) + groupTotals.savings,
              color: "text-emerald-400",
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
                <select value={catId} onChange={(e) => setCatId(Number(e.target.value))} className={selectCls}>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Monthly Limit</Label>
                <Input
                  required
                  value={limitMajor}
                  onChange={(e) => setLimitMajor(e.target.value)}
                  placeholder="2500"
                  className="w-36"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Currency</Label>
                <select
                  value={limitCurr}
                  onChange={(e) => setLimitCurr(e.target.value as CurrencyCode)}
                  className={selectCls}
                >
                  <option value="DKK">DKK</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
              <Button type="submit" className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold gap-1.5">
                <Plus className="h-4 w-4" />
                Save Budget
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCatModal(true)}
                className="gap-1.5 ml-auto"
              >
                <Tags className="h-4 w-4" />
                Edit Categories
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {budgets.map((b) => (
            <Card key={b.id}>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div>
                  <CardTitle className="text-sm">{b.categoryName}</CardTitle>
                  <CardDescription className="text-xs uppercase">{b.budgetGroup}</CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={b.pct >= 100 ? "destructive" : "secondary"} className="tabular-nums">
                    {b.pct}%
                  </Badge>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDelete(b.id)}
                    className="h-8 w-8 text-muted-foreground hover:text-rose-400"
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
      </div>

      {/* Edit Categories Dialog */}
      <Dialog open={showCatModal} onOpenChange={setShowCatModal}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit Categories</DialogTitle>
            <DialogDescription>
              Create, rename, recolor, or assign categories to Needs / Wants / Savings (50/30/20).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateCategory} className="flex flex-wrap items-end gap-2 pb-3 border-b border-border">
            <Input
              required
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="New category name..."
              className="flex-1 min-w-[160px]"
            />
            <select
              value={newCatType}
              onChange={(e) => setNewCatType(e.target.value as CategoryRow["type"])}
              className={selectCls}
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="transfer">Transfer</option>
            </select>
            <select
              value={newCatGroup}
              onChange={(e) => setNewCatGroup(e.target.value as CategoryRow["budgetGroup"])}
              className={selectCls}
            >
              <option value="needs">Needs</option>
              <option value="wants">Wants</option>
              <option value="savings">Savings</option>
            </select>
            <input
              type="color"
              value={newCatColor}
              onChange={(e) => setNewCatColor(e.target.value)}
              className="h-9 w-10 rounded-md border border-input bg-background p-1 cursor-pointer"
            />
            <Button type="submit" size="sm" className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold">
              Add
            </Button>
          </form>

          <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
            {allCategories.map((cat) => (
              <div key={cat.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
                <input
                  type="color"
                  value={cat.color}
                  onChange={(e) =>
                    setAllCategories((prev) =>
                      prev.map((c) => (c.id === cat.id ? { ...c, color: e.target.value } : c))
                    )
                  }
                  className="h-8 w-8 rounded border border-input bg-background p-0.5 cursor-pointer"
                />
                <Input
                  value={cat.name}
                  onChange={(e) =>
                    setAllCategories((prev) =>
                      prev.map((c) => (c.id === cat.id ? { ...c, name: e.target.value } : c))
                    )
                  }
                  className="h-8 flex-1 min-w-[140px] text-xs"
                />
                <select
                  value={cat.type}
                  onChange={(e) =>
                    setAllCategories((prev) =>
                      prev.map((c) =>
                        c.id === cat.id ? { ...c, type: e.target.value as CategoryRow["type"] } : c
                      )
                    )
                  }
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                  <option value="transfer">Transfer</option>
                </select>
                <select
                  value={cat.budgetGroup}
                  onChange={(e) =>
                    setAllCategories((prev) =>
                      prev.map((c) =>
                        c.id === cat.id
                          ? { ...c, budgetGroup: e.target.value as CategoryRow["budgetGroup"] }
                          : c
                      )
                    )
                  }
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="needs">Needs</option>
                  <option value="wants">Wants</option>
                  <option value="savings">Savings</option>
                </select>
                <Button
                  size="icon"
                  variant="secondary"
                  onClick={() => handleUpdateCategory(cat)}
                  title="Save category"
                  className="h-8 w-8 text-emerald-400"
                >
                  <Check className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => handleDeleteCategory(cat.id)}
                  title="Delete category"
                  className="h-8 w-8 text-muted-foreground hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
