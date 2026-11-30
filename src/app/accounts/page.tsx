"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Plus, Landmark, Link2, Trash2, CheckCircle2, AlertTriangle, Pencil } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useCurrency } from "@/components/CurrencyContext";
import type { CurrencyCode } from "@/lib/finance/currency";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface AccountRow {
  id: number;
  connectionId: number | null;
  iban: string | null;
  name: string;
  institution: string;
  country: string;
  type: "checking" | "savings" | "credit" | "investment" | "loan" | "cash";
  currency: CurrencyCode;
  balance: number;
  isManual: boolean;
  updatedAt: string;
}

interface ConnectionRow {
  id: number;
  aspspName: string;
  aspspCountry: string;
  status: string;
  validUntil: string;
  lastSyncedAt: string | null;
  lastError: string | null;
}

interface AspspOption {
  name: string;
  country: string;
}

export default function AccountsPage() {
  const { displayCurrency, formatNative, formatConverted } = useCurrency();
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [connections, setConnections] = useState<ConnectionRow[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBankModal, setShowBankModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountRow | null>(null);
  const [editName, setEditName] = useState("");

  const [name, setName] = useState("");
  const [institution, setInstitution] = useState("");
  const [country, setCountry] = useState<"DK" | "IT" | "OTHER">("DK");
  const [type, setType] = useState<AccountRow["type"]>("checking");
  const [currency, setCurrency] = useState<CurrencyCode>("DKK");
  const [balanceMajor, setBalanceMajor] = useState("");
  const [aprPercent, setAprPercent] = useState("0");

  const [ebCountry, setEbCountry] = useState<"DK" | "IT">("DK");
  const [ebConfigured, setEbConfigured] = useState<boolean | null>(null);
  const [aspsps, setAspsps] = useState<AspspOption[]>([]);
  const [bankSearch, setBankSearch] = useState("");
  const [ebError, setEbError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/accounts");
    if (res.ok) {
      const data = await res.json();
      setAccounts(data.accounts);
      setConnections(data.connections);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function loadAspsps(c: "DK" | "IT") {
    setEbCountry(c);
    setEbError(null);
    const res = await fetch(`/api/enable-banking/aspsps?country=${c}`);
    const data = await res.json();
    setEbConfigured(Boolean(data.configured));
    setAspsps(data.aspsps || []);
    if (data.error) setEbError(data.error);
  }

  async function handleConnectBank(aspsp: AspspOption) {
    setEbError(null);
    const res = await fetch("/api/enable-banking/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ aspspName: aspsp.name, aspspCountry: aspsp.country }),
    });
    const data = await res.json();
    if (!res.ok) {
      setEbError(data.error || "Failed to initiate bank auth");
      return;
    }
    if (data.url) window.location.href = data.url;
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        institution: institution || "Manual",
        country,
        type,
        currency,
        balanceMajor,
        aprPercent: Number(aprPercent) || 0,
      }),
    });
    if (res.ok) {
      setShowAddModal(false);
      setName("");
      setBalanceMajor("");
      load();
    }
  }

  async function handleRename(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAccount || !editName.trim()) return;
    const res = await fetch("/api/accounts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: editingAccount.id, name: editName.trim() }),
    });
    if (res.ok) {
      setEditingAccount(null);
      setEditName("");
      load();
    }
  }

  async function handleDelete(id: number) {
    await fetch(`/api/accounts?id=${id}`, { method: "DELETE" });
    load();
  }

  const filteredAspsps = aspsps.filter((a) =>
    a.name.toLowerCase().includes(bankSearch.toLowerCase())
  );

  const selectCls =
    "mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

  return (
    <AppShell
      title="Accounts & Bank Sync"
      subtitle="Connect Danish (DK) & Italian (IT) banks via Enable Banking PSD2 or manage manual accounts"
      onSynced={load}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap gap-3">
          <Button
            onClick={() => {
              setShowBankModal(true);
              loadAspsps("DK");
            }}
            className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold gap-2"
          >
            <Link2 className="h-4 w-4" />
            Connect Bank (Enable Banking)
          </Button>
          <Button variant="outline" onClick={() => setShowAddModal(true)} className="gap-2">
            <Plus className="h-4 w-4" />
            Add Manual Account
          </Button>
        </div>

        {connections.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">Live PSD2 Connections</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {connections.map((c) => {
                const daysLeft = Math.ceil(
                  (new Date(c.validUntil).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
                );
                return (
                  <div
                    key={c.id}
                    className="rounded-lg border border-border bg-muted/40 p-3.5 flex items-center justify-between"
                  >
                    <div>
                      <div className="text-sm font-medium">
                        {c.aspspName} ({c.aspspCountry})
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Last synced: {c.lastSyncedAt ? c.lastSyncedAt.slice(0, 16).replace("T", " ") : "Never"}
                      </div>
                    </div>
                    {c.status === "active" && daysLeft > 0 ? (
                      <Badge className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30 gap-1">
                        <CheckCircle2 className="h-3 w-3" />
                        {daysLeft}d consent
                      </Badge>
                    ) : (
                      <Badge variant="destructive" className="gap-1">
                        <AlertTriangle className="h-3 w-3" />
                        {c.status}
                      </Badge>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}

        {accounts.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-12 text-center space-y-3">
              <Landmark className="h-8 w-8 mx-auto text-muted-foreground" />
              <div className="text-sm font-medium">No accounts connected yet</div>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Connect your Danish or Italian bank with Enable Banking or add a manual account to start tracking your net worth.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {accounts.map((acc) => (
              <Card key={acc.id} className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center text-cyan-400">
                        <Landmark className="h-4 w-4" />
                      </div>
                      <div>
                        <CardTitle className="text-sm">{acc.name}</CardTitle>
                        <CardDescription className="text-xs">
                          {acc.institution} · {acc.country} · {acc.type}
                        </CardDescription>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setEditingAccount(acc);
                          setEditName(acc.name);
                        }}
                        title="Rename account"
                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(acc.id)}
                        title="Delete account"
                        className="h-8 w-8 text-muted-foreground hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  {acc.iban && (
                    <div className="pt-2 text-[11px] font-mono text-muted-foreground truncate">
                      {acc.iban}
                    </div>
                  )}
                </CardHeader>

                <CardContent className="pt-3 border-t border-border flex items-end justify-between">
                  <div>
                    <div className="text-[11px] text-muted-foreground">Native ({acc.currency})</div>
                    <div className={`text-lg font-bold tabular-nums ${acc.balance < 0 ? "text-rose-400" : ""}`}>
                      {formatNative(acc.balance, acc.currency)}
                    </div>
                  </div>
                  {acc.currency !== displayCurrency && (
                    <div className="text-right">
                      <div className="text-[11px] text-muted-foreground">In {displayCurrency}</div>
                      <div className="text-sm font-medium tabular-nums text-muted-foreground">
                        ≈ {formatConverted(acc.balance, acc.currency)}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Rename Account Dialog */}
      <Dialog open={Boolean(editingAccount)} onOpenChange={(open) => !open && setEditingAccount(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Account</DialogTitle>
            <DialogDescription>
              Update the display name for {editingAccount?.institution}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRename} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="rename-account">Account Name</Label>
              <Input
                id="rename-account"
                required
                autoFocus
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="e.g. Danske NemKonto"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditingAccount(null)}>
                Cancel
              </Button>
              <Button type="submit" className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold">
                Save Name
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Manual Account Dialog */}
      <Dialog open={showAddModal} onOpenChange={setShowAddModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Manual Account</DialogTitle>
            <DialogDescription>Track cash, investments, loans, or offline bank accounts.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateManual} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1">
                <Label>Account Name</Label>
                <Input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Danske Bank NemKonto"
                />
              </div>
              <div className="space-y-1">
                <Label>Institution</Label>
                <Input
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="Danske Bank / Intesa"
                />
              </div>
              <div className="space-y-1">
                <Label>Country</Label>
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value as "DK" | "IT" | "OTHER")}
                  className={selectCls}
                >
                  <option value="DK">Denmark (DK)</option>
                  <option value="IT">Italy (IT)</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Type</Label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as AccountRow["type"])}
                  className={selectCls}
                >
                  <option value="checking">Checking</option>
                  <option value="savings">Savings</option>
                  <option value="investment">Investment</option>
                  <option value="credit">Credit Card</option>
                  <option value="loan">Loan</option>
                  <option value="cash">Cash</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Currency</Label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className={selectCls}
                >
                  <option value="DKK">DKK</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Current Balance</Label>
                <Input
                  required
                  value={balanceMajor}
                  onChange={(e) => setBalanceMajor(e.target.value)}
                  placeholder="12500.00"
                />
              </div>
              <div className="space-y-1">
                <Label>APR % (loans)</Label>
                <Input
                  value={aprPercent}
                  onChange={(e) => setAprPercent(e.target.value)}
                  placeholder="4.0"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setShowAddModal(false)}>
                Cancel
              </Button>
              <Button type="submit" className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold">
                Save Account
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Enable Banking Connect Dialog */}
      <Dialog open={showBankModal} onOpenChange={setShowBankModal}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Connect Bank via Enable Banking</DialogTitle>
            <DialogDescription>Select your country and bank to authorize read-only PSD2 access.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex gap-2">
              {(["DK", "IT"] as const).map((c) => (
                <Button
                  key={c}
                  size="sm"
                  variant={ebCountry === c ? "default" : "outline"}
                  className={ebCountry === c ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400" : ""}
                  onClick={() => loadAspsps(c)}
                >
                  {c === "DK" ? "Denmark (DK)" : "Italy (IT)"}
                </Button>
              ))}
            </div>

            {ebConfigured === false ? (
              <Alert>
                <AlertTitle>Enable Banking Credentials Required</AlertTitle>
                <AlertDescription className="text-xs">
                  Add <code className="font-mono">ENABLE_BANKING_APP_ID</code> and{" "}
                  <code className="font-mono">ENABLE_BANKING_PRIVATE_KEY_PATH</code> to{" "}
                  <code className="font-mono">.env.local</code>, then restart the server.
                </AlertDescription>
              </Alert>
            ) : (
              <>
                <Input
                  value={bankSearch}
                  onChange={(e) => setBankSearch(e.target.value)}
                  placeholder="Search bank (e.g. Danske, Nordea, Intesa, Fineco)..."
                />
                {ebError && (
                  <Alert variant="destructive">
                    <AlertDescription className="text-xs">{ebError}</AlertDescription>
                  </Alert>
                )}
                <div className="max-h-64 overflow-y-auto divide-y divide-border rounded-lg border border-border">
                  {filteredAspsps.length === 0 ? (
                    <div className="p-4 text-xs text-muted-foreground text-center">No banks found</div>
                  ) : (
                    filteredAspsps.map((a) => (
                      <button
                        key={`${a.country}-${a.name}`}
                        onClick={() => handleConnectBank(a)}
                        className="w-full px-4 py-3 text-left text-sm hover:bg-muted/60 flex items-center justify-between cursor-pointer"
                      >
                        <span>{a.name}</span>
                        <span className="text-xs text-emerald-400">Connect →</span>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
