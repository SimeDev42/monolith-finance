"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Download, RefreshCw, Shield, RotateCcw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useCurrency } from "@/components/CurrencyContext";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";

interface SettingsData {
  displayCurrency: "EUR" | "DKK";
  fx: { rate: number; updatedAt: string };
  enableBanking: { configured: boolean; baseUrl: string; hasAppId: boolean };
  envPasswordLocked: boolean;
}

export default function SettingsPage() {
  const { refreshFx, setDisplayCurrency } = useCurrency();
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<{
    available: boolean;
    models: string[];
    selectedModel: string;
  } | null>(null);

  const load = useCallback(async () => {
    const [res, aiRes] = await Promise.all([fetch("/api/settings"), fetch("/api/ai/status")]);
    if (res.ok) setSettings(await res.json());
    if (aiRes.ok) setAiStatus(await aiRes.json());
  }, []);

  async function handleSelectModel(model: string) {
    const res = await fetch("/api/ai/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model }),
    });
    if (res.ok) {
      setStatusMsg(`Local AI model switched to ${model}.`);
      load();
    }
  }

  useEffect(() => {
    load();
  }, [load]);

  async function handleRefreshFx() {
    await refreshFx();
    await load();
    setStatusMsg("ECB EUR/DKK rate refreshed.");
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "change_password", password: newPassword }),
    });
    const data = await res.json();
    setStatusMsg(res.ok ? "Dashboard password updated." : data.error || "Failed");
    setNewPassword("");
  }

  async function handleClearData() {
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear_data" }),
    });
    setStatusMsg("All financial data cleared.");
  }

  return (
    <AppShell title="Settings & Security" subtitle="Currencies, Enable Banking status, LAN protection, and backups">
      <div className="space-y-6 max-w-3xl">
        {statusMsg && (
          <Alert className="border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            <AlertDescription className="text-xs">{statusMsg}</AlertDescription>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Dual Currency (EUR & DKK)</CardTitle>
            <CardDescription className="text-xs">
              Current rate:{" "}
              <span className="font-mono text-foreground">
                1 EUR = {settings?.fx.rate.toFixed(5) ?? "7.46038"} DKK
              </span>
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setDisplayCurrency("DKK")}>
              Default DKK
            </Button>
            <Button variant="outline" size="sm" onClick={() => setDisplayCurrency("EUR")}>
              Default EUR
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={handleRefreshFx}
              className="gap-1.5 text-emerald-400"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh ECB Rate
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center justify-between">
              Enable Banking PSD2 Integration
              <Badge variant={settings?.enableBanking.configured ? "default" : "secondary"}>
                {settings?.enableBanking.configured ? "Configured" : "Not Configured"}
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs">
              API Base: <code className="font-mono">{settings?.enableBanking.baseUrl}</code>
            </CardDescription>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center justify-between">
              Local AI Model (Ollama)
              <Badge variant={aiStatus?.available ? "default" : "secondary"}>
                {aiStatus?.available ? "Online" : "Offline"}
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs">
              Used for smart merchant categorization fallback and the AI Advisor chat.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            {aiStatus?.models.length ? (
              <select
                value={aiStatus.selectedModel}
                onChange={(e) => handleSelectModel(e.target.value)}
                className="h-9 rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                {aiStatus.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-muted-foreground">
                Active model: <code className="font-mono">{aiStatus?.selectedModel || "smallthinker:3b"}</code>
              </span>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Shield className="h-4 w-4 text-emerald-400" />
              Local Network Security
            </CardTitle>
            <CardDescription className="text-xs">
              Run <code className="font-mono text-foreground">npm run start:lan</code> to expose on your local network.
              All routes are protected by HttpOnly signed session cookies.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {settings?.envPasswordLocked ? (
              <p className="text-xs text-muted-foreground">
                Password is managed via <code className="font-mono">DASHBOARD_PASSWORD</code> in{" "}
                <code className="font-mono">.env.local</code>.
              </p>
            ) : (
              <form onSubmit={handleChangePassword} className="flex gap-2">
                <Input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 4 chars)"
                />
                <Button type="submit" className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold">
                  Update Password
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6 flex flex-wrap gap-3">
            <a
              href="/api/settings?export=json"
              className={buttonVariants({ variant: "outline", size: "sm", className: "gap-2" })}
            >
              <Download className="h-4 w-4" />
              Export Full JSON Backup
            </a>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleClearData}
              className="gap-2"
            >
              <RotateCcw className="h-4 w-4" />
              Clear All Financial Data
            </Button>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
