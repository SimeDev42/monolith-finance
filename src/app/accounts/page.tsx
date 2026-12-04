"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Plus, Landmark, Link2, Trash2, CheckCircle2, AlertTriangle, Pencil } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useCurrency } from "@/components/CurrencyContext";
import { useToast } from "@/components/ToastProvider";
import { ENABLE_BANKING_COUNTRIES } from "@/lib/enable-banking/countries";
import { SUPPORTED_CURRENCIES, type CurrencyCode } from "@/lib/finance/currency";
import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_LABELS,
  FLOW_ROLES,
  FLOW_ROLE_LABELS,
  resolveAccountFlowRole,
  type AccountType,
  type FlowRole,
} from "@/lib/finance/account-roles";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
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
  type: AccountType;
  flowRole?: FlowRole | null;
  effectiveFlowRole?: FlowRole;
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
  const { toast } = useToast();
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [connections, setConnections] = useState<ConnectionRow[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBankModal, setShowBankModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountRow | null>(null);
  const [editName, setEditName] = useState("");

  const [name, setName] = useState("");
  const [institution, setInstitution] = useState("");
  const [country, setCountry] = useState("DE");
  const [type, setType] = useState<AccountType>("checking");
  const [flowRoleInput, setFlowRoleInput] = useState<FlowRole>("operating");
  const [currency, setCurrency] = useState<CurrencyCode>("EUR");
  const [balanceMajor, setBalanceMajor] = useState("");
  const [aprPercent, setAprPercent] = useState("0");
  const [savingId, setSavingId] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState<AccountRow | null>(null);

  const [ebCountry, setEbCountry] = useState("DE");
  const [ebConfigured, setEbConfigured] = useState<boolean | null>(null);
  const [aspsps, setAspsps] = useState<AspspOption[]>([]);
  const [bankSearch, setBankSearch] = useState("");
  const [ebError, setEbError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/accounts");
      if (res.ok) {
        const data = await res.json();
        setAccounts(data.accounts);
        setConnections(data.connections);
        setNowMs(Date.now());
      }
    } finally {
      setLoading(false);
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

  async function loadAspsps(c: string) {
    setEbCountry(c);
    setEbError(null);
    const res = await fetch(`/api/enable-banking/aspsps?country=${encodeURIComponent(c)}`);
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
    if (data.url) window.location.assign(data.url);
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
        flowRole: flowRoleInput,
        currency,
        balanceMajor,
        aprPercent: Number(aprPercent) || 0,
      }),
    });
    if (res.ok) {
      setShowAddModal(false);
      setName("");
      setBalanceMajor("");
      setFlowRoleInput("operating");
      toast({ title: `Account "${name}" created`, tone: "success" });
      load();
    } else {
      toast({ title: "Failed to create account", tone: "error" });
    }
  }

  async function handleUpdateAccount(
    id: number,
    patch: { type?: AccountType; flowRole?: FlowRole }
  ) {
    setSavingId(id);
    setAccounts((prev) =>
      prev.map((a) => {
        if (a.id !== id) return a;
        const next = { ...a, ...patch };
        return {
          ...next,
          effectiveFlowRole: resolveAccountFlowRole(next),
        };
      })
    );
    try {
      await fetch("/api/accounts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      await load();
    } finally {
      setSavingId(null);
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
      toast({ title: `Renamed to "${editName.trim()}"`, tone: "success" });
      setEditingAccount(null);
      setEditName("");
      load();
    } else {
      toast({ title: "Failed to rename account", tone: "error" });
    }
  }

  async function handleDelete(id: number) {
    const res = await fetch(`/api/accounts?id=${id}`, { method: "DELETE" });
    if (res.ok) {
      toast({ title: "Account deleted", tone: "success" });
    } else {
      toast({ title: "Failed to delete account", tone: "error" });
    }
    load();
  }

  const filteredAspsps = aspsps.filter((a) =>
    a.name.toLowerCase().includes(bankSearch.toLowerCase())
  );

  function formatSyncTimestamp(iso: string | null): string {
    if (!iso) return "Never";
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso.slice(0, 16).replace("T", " ");
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(parsed);
  }

  return (
    <AppShell
      title="Accounts & Bank Sync"
      subtitle="Connect European banks via Enable Banking PSD2 or manage manual accounts worldwide"
      onSynced={load}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap gap-3">
          <Button
            onClick={() => {
              setShowBankModal(true);
              loadAspsps(ebCountry);
            }}
            className="font-semibold gap-2"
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
                  (new Date(c.validUntil).getTime() - nowMs) / (1000 * 60 * 60 * 24)
                );
                return (
                  <div
                    key={c.id}
                    className="rounded-lg bg-muted/35 p-3.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">
                        {c.aspspName} ({c.aspspCountry})
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Last synced: {formatSyncTimestamp(c.lastSyncedAt)}
                      </div>
                    </div>
                    {c.status === "active" && daysLeft > 0 ? (
                      <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 gap-1 shrink-0">
                        <CheckCircle2 className="h-3 w-3" />
                        {daysLeft}d consent
                      </Badge>
                    ) : (
                      <Badge variant="destructive" className="gap-1 shrink-0">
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

        {loading && accounts.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-52 rounded-xl border border-border bg-card animate-pulse" />
            ))}
          </div>
        ) : accounts.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-12 text-center space-y-3">
              <Landmark className="h-8 w-8 mx-auto text-muted-foreground" />
              <div className="text-sm font-medium">No accounts connected yet</div>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Connect your bank with Enable Banking or add a manual account to start tracking your net worth.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {accounts.map((acc) => (
              <Card key={acc.id} className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center text-cyan-600 dark:text-cyan-400 shrink-0">
                        <Landmark className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="text-sm truncate" title={acc.name}>{acc.name}</CardTitle>
                        <CardDescription className="text-xs truncate" title={`${acc.institution} · ${acc.country} · ${acc.type}`}>
                          {acc.institution} · {acc.country} · {acc.type}
                        </CardDescription>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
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
                        onClick={() => setConfirmDeleteAccount(acc)}
                        title="Delete account"
                        aria-label={`Delete account ${acc.name}`}
                        className="h-8 w-8 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  {acc.iban && (
                    <div className="pt-2 text-[11px] font-mono text-muted-foreground truncate" title={acc.iban}>
                      {acc.iban}
                    </div>
                  )}
                </CardHeader>

                <CardContent className="pt-3 border-t border-border space-y-3">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] text-muted-foreground">Native ({acc.currency})</div>
                      <div className={`text-lg font-bold tabular-nums ${acc.balance < 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>
                        {formatNative(acc.balance, acc.currency)}
                      </div>
                    </div>
                    {acc.currency !== displayCurrency && (
                      <div className="text-right ml-auto">
                        <div className="text-[11px] text-muted-foreground">In {displayCurrency}</div>
                        <div className="text-sm font-medium tabular-nums text-muted-foreground">
                          ≈ {formatConverted(acc.balance, acc.currency)}
                        </div>
                      </div>
                    )}
                  </div>

                  {(() => {
                    const activeRole = acc.effectiveFlowRole ?? resolveAccountFlowRole(acc);
                    const roleDotClass =
                      activeRole === "cushion"
                        ? "bg-cyan-400"
                        : activeRole === "investment"
                        ? "bg-violet-400"
                        : activeRole === "excluded"
                        ? "bg-muted-foreground/50"
                        : "bg-emerald-400";
                    return (
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/60">
                        <div>
                          <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider block mb-1">
                            Account Type
                          </label>
                          <NativeSelect
                            aria-label={`Account type for ${acc.name}`}
                            value={acc.type}
                            disabled={savingId === acc.id}
                            onChange={(e) =>
                              void handleUpdateAccount(acc.id, {
                                type: e.target.value as AccountType,
                              })
                            }
                            className="h-8 px-2 text-xs"
                          >
                            {ACCOUNT_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {ACCOUNT_TYPE_LABELS[t]}
                              </option>
                            ))}
                          </NativeSelect>
                        </div>
                        <div>
                          <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-1.5 mb-1">
                            <span className={`h-1.5 w-1.5 rounded-full ${roleDotClass}`} />
                            Money Flow Role
                          </label>
                          <NativeSelect
                            aria-label={`Money flow role for ${acc.name}`}
                            value={activeRole}
                            disabled={savingId === acc.id}
                            onChange={(e) =>
                              void handleUpdateAccount(acc.id, {
                                flowRole: e.target.value as FlowRole,
                              })
                            }
                            className="h-8 px-2 text-xs"
                          >
                            {FLOW_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {FLOW_ROLE_LABELS[r]}
                              </option>
                            ))}
                          </NativeSelect>
                        </div>
                      </div>
                    );
                  })()}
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
                placeholder="e.g. Main Checking"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditingAccount(null)}>
                Cancel
              </Button>
              <Button type="submit" className="font-semibold">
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
                  placeholder="e.g. Main Checking"
                />
              </div>
              <div className="space-y-1">
                <Label>Institution</Label>
                <Input
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="Bank / Institution"
                />
              </div>
              <div className="space-y-1">
                <Label>Country</Label>
                <NativeSelect
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="mt-1"
                >
                  {ENABLE_BANKING_COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                  <option value="US">United States (US)</option>
                  <option value="CA">Canada (CA)</option>
                  <option value="AU">Australia (AU)</option>
                  <option value="OTHER">Other</option>
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label>Type</Label>
                <NativeSelect
                  value={type}
                  onChange={(e) => {
                    const nextType = e.target.value as AccountType;
                    setType(nextType);
                    if (nextType === "investment") setFlowRoleInput("investment");
                    else if (nextType === "savings") setFlowRoleInput("cushion");
                    else setFlowRoleInput("operating");
                  }}
                  className="mt-1"
                >
                  <option value="checking">Checking</option>
                  <option value="savings">Savings</option>
                  <option value="investment">Investment</option>
                  <option value="credit">Credit Card</option>
                  <option value="loan">Loan</option>
                  <option value="cash">Cash</option>
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label>Money Flow Role</Label>
                <NativeSelect
                  value={flowRoleInput}
                  onChange={(e) => setFlowRoleInput(e.target.value as FlowRole)}
                  className="mt-1"
                >
                  {FLOW_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {FLOW_ROLE_LABELS[r]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label>Currency</Label>
                <NativeSelect
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="mt-1"
                >
                  {SUPPORTED_CURRENCIES.map((curr) => (
                    <option key={curr} value={curr}>
                      {curr}
                    </option>
                  ))}
                </NativeSelect>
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
              <Button type="submit" className="font-semibold">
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
            <div className="space-y-1">
              <Label htmlFor="eb-country-select" className="text-xs">Country</Label>
              <NativeSelect
                id="eb-country-select"
                value={ebCountry}
                onChange={(e) => void loadAspsps(e.target.value)}
              >
                {ENABLE_BANKING_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>

            {ebConfigured === false ? (
              <Alert>
                <AlertTitle>Enable Banking Credentials Required</AlertTitle>
                <AlertDescription className="text-xs">
                  Add <code className="font-mono">ENABLE_BANKING_APP_ID</code> and{" "}
                  <code className="font-mono">ENABLE_BANKING_PRIVATE_KEY_PATH</code> to{" "}
                  <code className="font-mono">.env</code>, then restart the server.
                </AlertDescription>
              </Alert>
            ) : (
              <>
                <Input
                  value={bankSearch}
                  onChange={(e) => setBankSearch(e.target.value)}
                  placeholder="Search bank by name..."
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
                        <span className="text-xs text-emerald-600 dark:text-emerald-400">Connect →</span>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDeleteAccount !== null}
        onOpenChange={(open) => !open && setConfirmDeleteAccount(null)}
        title="Delete Account?"
        description={
          confirmDeleteAccount
            ? `Permanently delete "${confirmDeleteAccount.name}" and all transactions imported under it?`
            : ""
        }
        confirmLabel="Delete Account"
        onConfirm={async () => {
          if (confirmDeleteAccount) {
            await handleDelete(confirmDeleteAccount.id);
          }
        }}
      />
    </AppShell>
  );
}
