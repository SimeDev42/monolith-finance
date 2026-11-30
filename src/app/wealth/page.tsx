"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useCurrency } from "@/components/CurrencyContext";
import type { CurrencyCode } from "@/lib/finance/currency";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface HoldingRow {
  id: number;
  accountId: number;
  symbol: string;
  name: string;
  assetClass: "equity" | "etf" | "crypto" | "bond" | "real_estate" | "cash";
  quantity: number;
  costBasis: number;
  currentPrice: number;
  currency: CurrencyCode;
}

interface PayoffResult {
  strategy: string;
  monthsToPayoff: number;
  totalInterestPaidMinor: number;
  payoffOrder: string[];
}

export default function WealthPage() {
  const { displayCurrency, formatNative, formatConverted } = useCurrency();
  const [holdings, setHoldings] = useState<HoldingRow[]>([]);
  const [invAccounts, setInvAccounts] = useState<{ id: number; name: string }[]>([]);
  const [debtBudget, setDebtBudget] = useState("2500");
  const [payoff, setPayoff] = useState<{ avalanche: PayoffResult; snowball: PayoffResult } | null>(null);

  const [accountId, setAccountId] = useState<number>(0);
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [assetClass, setAssetClass] = useState<HoldingRow["assetClass"]>("etf");
  const [quantity, setQuantity] = useState("");
  const [costBasisMajor, setCostBasisMajor] = useState("");
  const [currentPriceMajor, setCurrentPriceMajor] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("EUR");

  const load = useCallback(async () => {
    const res = await fetch(`/api/wealth?currency=${displayCurrency}&debtBudget=${debtBudget}`);
    if (res.ok) {
      const data = await res.json();
      setHoldings(data.holdings);
      setInvAccounts(data.investmentAccounts);
      setPayoff(data.payoffComparison);
      if (!accountId && data.investmentAccounts[0]) setAccountId(data.investmentAccounts[0].id);
    }
  }, [displayCurrency, debtBudget, accountId]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!accountId) return;
    await fetch("/api/wealth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId,
        symbol,
        name,
        assetClass,
        quantity: Number(quantity),
        costBasisMajor,
        currentPriceMajor,
        currency,
      }),
    });
    setSymbol("");
    setName("");
    setQuantity("");
    setCostBasisMajor("");
    setCurrentPriceMajor("");
    load();
  }

  async function handleDelete(id: number) {
    await fetch(`/api/wealth?id=${id}`, { method: "DELETE" });
    load();
  }

  const selectCls =
    "h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

  return (
    <AppShell
      title="Investments & Debt Payoff"
      subtitle="Track ETFs/equities and compare Avalanche vs. Snowball debt payoff strategies"
      onSynced={load}
    >
      <div className="space-y-6">
        {invAccounts.length > 0 && (
          <Card>
            <CardContent className="pt-6">
              <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3">
                <select value={accountId} onChange={(e) => setAccountId(Number(e.target.value))} className={selectCls}>
                  {invAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <Input
                  required
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  placeholder="Ticker (VWCE.DE)"
                  className="w-32"
                />
                <Input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Asset Name"
                  className="flex-1 min-w-[160px]"
                />
                <select
                  value={assetClass}
                  onChange={(e) => setAssetClass(e.target.value as HoldingRow["assetClass"])}
                  className={selectCls}
                >
                  <option value="etf">ETF</option>
                  <option value="equity">Equity</option>
                  <option value="crypto">Crypto</option>
                  <option value="bond">Bond</option>
                </select>
                <Input
                  required
                  type="number"
                  step="any"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="Qty"
                  className="w-24"
                />
                <Input
                  required
                  value={costBasisMajor}
                  onChange={(e) => setCostBasisMajor(e.target.value)}
                  placeholder="Avg Cost"
                  className="w-24"
                />
                <Input
                  required
                  value={currentPriceMajor}
                  onChange={(e) => setCurrentPriceMajor(e.target.value)}
                  placeholder="Price"
                  className="w-24"
                />
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className={selectCls}
                >
                  <option value="EUR">EUR</option>
                  <option value="DKK">DKK</option>
                </select>
                <Button type="submit" className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold gap-1.5">
                  <Plus className="h-4 w-4" />
                  Add
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Symbol</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Class</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Market Value</TableHead>
                <TableHead className="text-right">Unrealized P&L</TableHead>
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {holdings.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-xs text-muted-foreground">
                    No investment holdings yet. Add an investment account in Accounts to start tracking holdings.
                  </TableCell>
                </TableRow>
              ) : (
                holdings.map((h) => {
                  const valueMinor = Math.round(h.quantity * h.currentPrice);
                  const costMinor = Math.round(h.quantity * h.costBasis);
                  const pnl = valueMinor - costMinor;
                  return (
                    <TableRow key={h.id}>
                      <TableCell className="font-mono font-semibold text-cyan-400 text-xs">{h.symbol}</TableCell>
                      <TableCell className="text-xs">{h.name}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="uppercase text-[10px]">
                          {h.assetClass}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs">{h.quantity}</TableCell>
                      <TableCell className="text-right tabular-nums text-xs">
                        <div>{formatNative(valueMinor, h.currency)}</div>
                        {h.currency !== displayCurrency && (
                          <div className="text-[11px] text-muted-foreground">
                            ≈ {formatConverted(valueMinor, h.currency)}
                          </div>
                        )}
                      </TableCell>
                      <TableCell
                        className={`text-right font-semibold tabular-nums text-xs ${
                          pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {formatNative(pnl, h.currency, { showSign: true })}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDelete(h.id)}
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

        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm">Debt Payoff Simulator</CardTitle>
              <CardDescription className="text-xs">
                Compare Avalanche (highest APR) vs. Snowball (smallest balance)
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Monthly Payment ({displayCurrency}):</span>
              <Input
                type="number"
                value={debtBudget}
                onChange={(e) => setDebtBudget(e.target.value)}
                className="w-28"
              />
            </div>
          </CardHeader>
          {payoff && (
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[payoff.avalanche, payoff.snowball].map((res) => (
                <div key={res.strategy} className="rounded-lg border border-border bg-muted/40 p-4">
                  <div className="text-xs uppercase font-semibold text-emerald-400">{res.strategy}</div>
                  <div className="text-xl font-bold mt-1">{res.monthsToPayoff} months to debt-free</div>
                  <div className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Total interest: {formatNative(res.totalInterestPaidMinor, displayCurrency)}
                  </div>
                </div>
              ))}
            </CardContent>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
