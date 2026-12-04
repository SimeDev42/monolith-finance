"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useCurrency } from "@/components/CurrencyContext";
import {
  convertMinorUnits,
  SUPPORTED_CURRENCIES,
  type CurrencyCode,
} from "@/lib/finance/currency";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";

interface RecurringRow {
  id: number;
  name: string;
  amount: number;
  currency: CurrencyCode;
  cadence: "weekly" | "monthly" | "quarterly" | "yearly";
  nextDueDate: string;
  type: "bill" | "subscription" | "income";
  isActive: boolean;
}

interface DetectedPattern {
  key: string;
  name: string;
  amount: number;
  currency: CurrencyCode;
  cadence: "weekly" | "monthly" | "quarterly" | "yearly";
  nextDueDate: string;
  type: "bill" | "subscription" | "income";
  occurrences: number;
  priceHikePct: number | null;
}

export default function RecurringPage() {
  const { displayCurrency, fxRates, formatNative, formatConverted } = useCurrency();
  const [items, setItems] = useState<RecurringRow[]>([]);
  const [detected, setDetected] = useState<DetectedPattern[]>([]);

  const [name, setName] = useState("");
  const [amountMajor, setAmountMajor] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("EUR");
  const [cadence, setCadence] = useState<RecurringRow["cadence"]>("monthly");
  const [type, setType] = useState<RecurringRow["type"]>("subscription");
  const [nextDueDate, setNextDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<RecurringRow | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/recurring");
    if (res.ok) {
      const data = await res.json();
      setItems(data.items);
      setDetected(data.detectedPatterns || []);
    }
  }, []);

  async function trackDetected(d: DetectedPattern) {
    await fetch("/api/recurring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: d.name,
        amountMajor: (Math.abs(d.amount) / 100).toFixed(2),
        currency: d.currency,
        cadence: d.cadence,
        type: d.type,
        nextDueDate: d.nextDueDate,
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

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    await fetch("/api/recurring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, amountMajor, currency, cadence, type, nextDueDate }),
    });
    setName("");
    setAmountMajor("");
    load();
  }

  async function toggleActive(item: RecurringRow) {
    await fetch("/api/recurring", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, isActive: !item.isActive }),
    });
    load();
  }

  async function handleDelete(id: number) {
    await fetch(`/api/recurring?id=${id}`, { method: "DELETE" });
    load();
  }

  const monthlyFactor = (c: RecurringRow["cadence"]) =>
    c === "weekly" ? 4.33 : c === "quarterly" ? 1 / 3 : c === "yearly" ? 1 / 12 : 1;

  const monthlyBills = items
    .filter((i) => i.isActive && i.amount < 0)
    .reduce(
      (sum, i) =>
        sum +
        Math.round(
          Math.abs(convertMinorUnits(i.amount, i.currency, displayCurrency, fxRates)) *
            monthlyFactor(i.cadence)
        ),
      0
    );

  const monthlyIncome = items
    .filter((i) => i.isActive && i.amount > 0)
    .reduce(
      (sum, i) =>
        sum +
        Math.round(
          convertMinorUnits(i.amount, i.currency, displayCurrency, fxRates) *
            monthlyFactor(i.cadence)
        ),
      0
    );

  return (
    <AppShell
      title="Recurring Bills & Subscriptions"
      subtitle="Track fixed monthly obligations, subscriptions, and recurring income"
      onSynced={load}
    >
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs">Monthly Recurring Income</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatNative(monthlyIncome, displayCurrency)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs">Monthly Bills & Subscriptions</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums text-rose-600 dark:text-rose-400">
                {formatNative(monthlyBills, displayCurrency)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs">Annualized Recurring Cost</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">
                {formatNative(monthlyBills * 12, displayCurrency)}
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="pt-6">
            <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3">
              <Input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name (e.g. Rent, Gym, Streaming)"
                className="flex-1 min-w-[160px]"
              />
              <Input
                required
                value={amountMajor}
                onChange={(e) => setAmountMajor(e.target.value)}
                placeholder="Amount"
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
              <NativeSelect
                value={type}
                onChange={(e) => setType(e.target.value as RecurringRow["type"])}
                className="w-auto"
              >
                <option value="subscription">Subscription</option>
                <option value="bill">Bill</option>
                <option value="income">Income</option>
              </NativeSelect>
              <NativeSelect
                value={cadence}
                onChange={(e) => setCadence(e.target.value as RecurringRow["cadence"])}
                className="w-auto"
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
              </NativeSelect>
              <Input
                type="date"
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                className="w-40"
              />
              <Button type="submit" className="font-semibold gap-1.5">
                <Plus className="h-4 w-4" />
                Add
              </Button>
            </form>
          </CardContent>
        </Card>

        {detected.length > 0 && (
          <Card className="border-cyan-500/30 bg-cyan-500/5">
            <CardHeader className="pb-2">
              <div className="text-sm font-semibold">Detected Recurring Patterns</div>
              <CardDescription className="text-xs">
                Automatically discovered from your transaction history (excluding spare-change roundups)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {detected.map((d) => (
                <div
                  key={d.key}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/60 p-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium flex flex-wrap items-center gap-2">
                      <span className="truncate" title={d.name}>{d.name}</span>
                      <Badge variant="outline" className="shrink-0">{d.cadence}</Badge>
                      <Badge variant="secondary" className="shrink-0">{d.occurrences}x seen</Badge>
                      {d.priceHikePct !== null && (
                        <Badge variant="destructive" className="shrink-0">+{d.priceHikePct}% price hike</Badge>
                      )}
                    </div>
                    <div className="text-muted-foreground mt-0.5">
                      Next est: {d.nextDueDate} · {formatNative(d.amount, d.currency, { showSign: true })}
                    </div>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => trackDetected(d)} className="shrink-0">
                    Track
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="p-0 divide-y divide-border">
            {items.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                No recurring bills or subscriptions added yet.
              </div>
            ) : (
              items.map((item) => (
                <div key={item.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <Switch
                      checked={item.isActive}
                      aria-label={`Toggle ${item.name}`}
                      onCheckedChange={() => toggleActive(item)}
                      className="shrink-0"
                    />
                    <div className="min-w-0">
                      <div
                        title={item.name}
                        className={`text-sm font-medium truncate ${item.isActive ? "" : "text-muted-foreground line-through"}`}
                      >
                        {item.name}
                      </div>
                      <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-2 mt-0.5">
                        <Badge variant="outline" className="text-[10px] py-0 shrink-0">
                          {item.type}
                        </Badge>
                        <span>{item.cadence}</span>
                        <span>· Next: {item.nextDueDate}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className={`text-sm font-semibold tabular-nums ${item.amount >= 0 ? "text-emerald-600 dark:text-emerald-400" : ""}`}>
                        {formatNative(item.amount, item.currency, { showSign: true })}
                      </div>
                      {item.currency !== displayCurrency && (
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          ≈ {formatConverted(item.amount, item.currency, { showSign: true })}
                        </div>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setConfirmDeleteItem(item)}
                      aria-label={`Delete recurring item ${item.name}`}
                      className="h-8 w-8 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmDeleteItem !== null}
        onOpenChange={(open) => !open && setConfirmDeleteItem(null)}
        title="Delete Recurring Item?"
        description={
          confirmDeleteItem
            ? `Permanently delete recurring item "${confirmDeleteItem.name}"?`
            : ""
        }
        confirmLabel="Delete Item"
        onConfirm={async () => {
          if (confirmDeleteItem) {
            await handleDelete(confirmDeleteItem.id);
          }
        }}
      />
    </AppShell>
  );
}
