"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Landmark, Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useCurrency } from "@/components/CurrencyContext";
import { SUPPORTED_CURRENCIES, type CurrencyCode } from "@/lib/finance/currency";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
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
  const [debouncedDebtBudget, setDebouncedDebtBudget] = useState("2500");
  const [payoff, setPayoff] = useState<{ avalanche: PayoffResult; snowball: PayoffResult } | null>(null);

  const [accountId, setAccountId] = useState<number>(0);
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [assetClass, setAssetClass] = useState<HoldingRow["assetClass"]>("etf");
  const [quantity, setQuantity] = useState("");
  const [costBasisMajor, setCostBasisMajor] = useState("");
  const [currentPriceMajor, setCurrentPriceMajor] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("EUR");
  const [confirmDeleteHolding, setConfirmDeleteHolding] = useState<HoldingRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedDebtBudget(debtBudget), 350);
    return () => clearTimeout(t);
  }, [debtBudget]);

  const load = useCallback(async () => {
    const res = await fetch(
      `/api/wealth?currency=${displayCurrency}&debtBudget=${encodeURIComponent(debouncedDebtBudget)}`
    );
    if (res.ok) {
      const data = await res.json();
      setHoldings(data.holdings);
      setInvAccounts(data.investmentAccounts);
      setPayoff(data.payoffComparison);
      setAccountId((prev) => prev || data.investmentAccounts[0]?.id || 0);
    }
  }, [displayCurrency, debouncedDebtBudget]);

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

  return (
    <AppShell
      title="Investments & Debt Payoff"
      subtitle="Track ETFs/equities and compare Avalanche vs. Snowball debt payoff strategies"
      onSynced={load}
    >
      <div className="space-y-6">
        {invAccounts.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3 text-center sm:text-left">
                <Landmark className="h-6 w-6 text-muted-foreground shrink-0 hidden sm:block" />
                <div>
                  <div className="text-sm font-medium">No investment accounts configured yet</div>
                  <p className="text-xs text-muted-foreground">
                    Create an account with type &quot;Investment&quot; first so holdings can link to it.
                  </p>
                </div>
              </div>
              <Link
                href="/accounts"
                className={buttonVariants({ variant: "outline", size: "sm", className: "shrink-0" })}
              >
                Open Accounts
              </Link>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="pt-6">
              <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3">
                <NativeSelect
                  value={accountId}
                  onChange={(e) => setAccountId(Number(e.target.value))}
                  className="w-auto"
                >
                  {invAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </NativeSelect>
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
                <NativeSelect
                  value={assetClass}
                  onChange={(e) => setAssetClass(e.target.value as HoldingRow["assetClass"])}
                  className="w-auto"
                >
                  <option value="etf">ETF</option>
                  <option value="equity">Equity</option>
                  <option value="crypto">Crypto</option>
                  <option value="bond">Bond</option>
                </NativeSelect>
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
                      <TableCell className="font-mono font-semibold text-cyan-600 dark:text-cyan-400 text-xs">{h.symbol}</TableCell>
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
                          pnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {formatNative(pnl, h.currency, { showSign: true })}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setConfirmDeleteHolding(h)}
                          aria-label={`Delete holding ${h.symbol}`}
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
                  <div className="text-xs uppercase font-semibold text-emerald-600 dark:text-emerald-400">{res.strategy}</div>
                  <div className="text-xl font-bold mt-1">
                    {res.monthsToPayoff} {res.monthsToPayoff === 1 ? "month" : "months"} to debt-free
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Total interest: {formatNative(res.totalInterestPaidMinor, displayCurrency)}
                  </div>
                </div>
              ))}
            </CardContent>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={confirmDeleteHolding !== null}
        onOpenChange={(open) => !open && setConfirmDeleteHolding(null)}
        title="Delete Holding?"
        description={
          confirmDeleteHolding
            ? `Permanently delete holding "${confirmDeleteHolding.symbol} (${confirmDeleteHolding.name})"?`
            : ""
        }
        confirmLabel="Delete Holding"
        onConfirm={async () => {
          if (confirmDeleteHolding) {
            await handleDelete(confirmDeleteHolding.id);
          }
        }}
      />
    </AppShell>
  );
}
