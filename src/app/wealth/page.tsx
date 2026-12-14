"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { ExternalLink, Landmark, Link2, Plus, RefreshCw, Trash2, Unlink } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useCurrency } from "@/components/CurrencyContext";
import { SUPPORTED_CURRENCIES, type CurrencyCode } from "@/lib/finance/currency";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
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

interface SaxoStatusState {
  configured: boolean;
  configError: string | null;
  env: "live" | "sim";
  connected: boolean;
  needsReauth: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  accountCount: number;
  positionCount: number;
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
  const [saxoStatus, setSaxoStatus] = useState<SaxoStatusState | null>(null);
  const [saxoBusy, setSaxoBusy] = useState<"connect" | "sync" | "disconnect" | null>(null);
  const [saxoNotice, setSaxoNotice] = useState<{ tone: "success" | "error"; text: string } | null>(
    null
  );
  const [confirmDisconnectSaxo, setConfirmDisconnectSaxo] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedDebtBudget(debtBudget), 350);
    return () => clearTimeout(t);
  }, [debtBudget]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active || typeof window === "undefined") return;
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("saxo_connected") === "1") {
        setSaxoNotice({ tone: "success", text: "Saxo Bank account connected and portfolio synced." });
      } else if (sp.get("saxo_error")) {
        setSaxoNotice({
          tone: "error",
          text: sp.get("saxo_error") || "Saxo Bank connection failed.",
        });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const load = useCallback(async () => {
    const [res, saxoRes] = await Promise.all([
      fetch(
        `/api/wealth?currency=${displayCurrency}&debtBudget=${encodeURIComponent(debouncedDebtBudget)}`
      ),
      fetch("/api/saxo/status").catch(() => null),
    ]);
    if (res.ok) {
      const data = await res.json();
      setHoldings(data.holdings);
      setInvAccounts(data.investmentAccounts);
      setPayoff(data.payoffComparison);
      setAccountId((prev) => prev || data.investmentAccounts[0]?.id || 0);
    }
    if (saxoRes && saxoRes.ok) {
      setSaxoStatus(await saxoRes.json());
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

  async function handleSaxoConnect() {
    if (saxoBusy) return;
    setSaxoBusy("connect");
    setSaxoNotice(null);
    try {
      const res = await fetch("/api/saxo/connect", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) {
        setSaxoNotice({
          tone: "error",
          text: data?.error || "Unable to start Saxo Bank authorization.",
        });
        return;
      }
      window.location.href = data.url;
    } finally {
      setSaxoBusy(null);
    }
  }

  async function handleSaxoSync() {
    if (saxoBusy) return;
    setSaxoBusy("sync");
    setSaxoNotice(null);
    try {
      const res = await fetch("/api/saxo/sync", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setSaxoNotice({
          tone: "error",
          text: data?.error || "Saxo Bank sync failed.",
        });
        if (data?.status) setSaxoStatus(data.status);
        return;
      }
      if (data?.status) setSaxoStatus(data.status);
      setSaxoNotice({
        tone: "success",
        text: `Synced ${data?.syncedAccounts ?? 0} Saxo ${
          data?.syncedAccounts === 1 ? "account" : "accounts"
        } and ${data?.syncedPositions ?? 0} open ${
          data?.syncedPositions === 1 ? "position" : "positions"
        }.`,
      });
      await load();
    } finally {
      setSaxoBusy(null);
    }
  }

  async function handleSaxoDisconnect() {
    if (saxoBusy) return;
    setSaxoBusy("disconnect");
    setSaxoNotice(null);
    try {
      const res = await fetch("/api/saxo/status", { method: "DELETE" });
      if (res.ok) {
        setSaxoStatus(await res.json());
        setSaxoNotice({ tone: "success", text: "Saxo Bank connection removed." });
      }
    } finally {
      setSaxoBusy(null);
    }
  }

  return (
    <AppShell
      title="Investments & Debt Payoff"
      subtitle="Track ETFs/equities and compare Avalanche vs. Snowball debt payoff strategies"
      onSynced={load}
    >
      <div className="space-y-6">
        {saxoNotice && (
          <Alert
            variant={saxoNotice.tone === "error" ? "destructive" : "default"}
            className={
              saxoNotice.tone === "success"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : undefined
            }
          >
            <AlertDescription className="text-xs">{saxoNotice.text}</AlertDescription>
          </Alert>
        )}

        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-sm">Saxo Bank Portfolio (Read-Only)</CardTitle>
                <Badge
                  variant={
                    saxoStatus?.connected && !saxoStatus.needsReauth
                      ? "default"
                      : saxoStatus?.needsReauth
                      ? "destructive"
                      : "secondary"
                  }
                >
                  {saxoStatus?.connected
                    ? saxoStatus.needsReauth
                      ? "Session Expired"
                      : `Connected · ${saxoStatus.env.toUpperCase()}`
                    : "Not Connected"}
                </Badge>
              </div>
              <CardDescription className="text-xs">
                {saxoStatus?.connected ? (
                  <>
                    {saxoStatus.accountCount}{" "}
                    {saxoStatus.accountCount === 1 ? "account" : "accounts"},{" "}
                    {saxoStatus.positionCount}{" "}
                    {saxoStatus.positionCount === 1 ? "position" : "positions"}
                    {saxoStatus.lastSyncedAt && (
                      <>
                        {" "}
                        · Last synced{" "}
                        {new Date(saxoStatus.lastSyncedAt).toLocaleString(undefined, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </>
                    )}
                  </>
                ) : saxoStatus?.configured === false ? (
                  "Add SAXO_APP_KEY and SAXO_APP_SECRET in .env from developer.saxo to enable read-only sync."
                ) : (
                  "Connect your personal Saxo OpenAPI account to read balances and open positions."
                )}
              </CardDescription>
              {saxoStatus?.lastError && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{saxoStatus.lastError}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {saxoStatus?.connected ? (
                <>
                  {saxoStatus.needsReauth ? (
                    <Button
                      size="sm"
                      disabled={saxoBusy !== null}
                      onClick={handleSaxoConnect}
                      className="gap-1.5 text-xs"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      Reconnect
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={saxoBusy !== null}
                      onClick={handleSaxoSync}
                      className="gap-1.5 text-xs"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${saxoBusy === "sync" ? "animate-spin" : ""}`}
                      />
                      {saxoBusy === "sync" ? "Syncing..." : "Sync Saxo"}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={saxoBusy !== null}
                    onClick={() => setConfirmDisconnectSaxo(true)}
                    className="gap-1.5 text-xs text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    <Unlink className="h-3.5 w-3.5" />
                    Disconnect
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant={saxoStatus?.configured ? "default" : "outline"}
                  disabled={saxoBusy !== null || saxoStatus?.configured === false}
                  onClick={handleSaxoConnect}
                  className="gap-1.5 text-xs"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {saxoBusy === "connect" ? "Redirecting..." : "Connect Saxo"}
                </Button>
              )}
            </div>
          </CardHeader>
        </Card>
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
      <ConfirmDialog
        open={confirmDisconnectSaxo}
        onOpenChange={setConfirmDisconnectSaxo}
        title="Disconnect Saxo Bank?"
        description="Remove stored Saxo OAuth tokens from Monolith? Already synced accounts and holdings will stay until you delete them."
        confirmLabel="Disconnect"
        onConfirm={handleSaxoDisconnect}
      />
    </AppShell>
  );
}
