"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { Clock, Download, FileText, Plus, RefreshCw, RotateCcw, Shield, ShieldCheck, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  DOC_TEMPLATE_FIELDS,
  DOC_TYPE_KEYS,
  slugifyFieldKey,
  type CustomTemplatesMap,
  type DocTypeKey,
  type TemplateFieldDef,
} from "@/lib/documents/templates";
import { useCurrency } from "@/components/CurrencyContext";
import { CURRENCY_META, SUPPORTED_CURRENCIES, type CurrencyCode } from "@/lib/finance/currency";
import { useToast } from "@/components/ToastProvider";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface AutoSyncStatus {
  enabled: boolean;
  intervalMinutes: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastResult: {
    ranAt: string;
    syncedConnections: number;
    expiredConnections: number;
    newTransactions: number;
    saxoSyncedAccounts?: number;
    saxoSyncedPositions?: number;
    errors: string[];
  } | null;
}

const AUTO_SYNC_PRESET_OPTIONS = [
  { value: "15", label: "Every 15 minutes" },
  { value: "30", label: "Every 30 minutes" },
  { value: "60", label: "Every hour" },
  { value: "180", label: "Every 3 hours" },
  { value: "360", label: "Every 6 hours (Recommended)" },
  { value: "720", label: "Every 12 hours" },
  { value: "1440", label: "Once daily (24h)" },
] as const;

interface SettingsData {
  displayCurrency: CurrencyCode;
  secondaryCurrency?: CurrencyCode;
  fx: { rate: number; updatedAt: string };
  enableBanking: { configured: boolean; baseUrl: string; hasAppId: boolean };
  bankAutoSync?: AutoSyncStatus;
  envPasswordLocked: boolean;
}

export default function SettingsPage() {
  const {
    displayCurrency,
    secondaryCurrency,
    fxRates,
    refreshFx,
    setDisplayCurrency,
    setSecondaryCurrency,
  } = useCurrency();
  const { toast } = useToast();
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ tone: "success" | "error"; text: string } | null>(
    null
  );
  const [aiStatus, setAiStatus] = useState<{
    available: boolean;
    models: string[];
    selectedModel: string;
    url?: string;
    defaultUrl?: string;
    isCustomUrl?: boolean;
  } | null>(null);
  const [ollamaUrlInput, setOllamaUrlInput] = useState("http://127.0.0.1:11434");
  const [savingOllamaUrl, setSavingOllamaUrl] = useState(false);
  const [blocklistText, setBlocklistText] = useState("");
  const [redactionModelInput, setRedactionModelInput] = useState("");
  const [customTemplates, setCustomTemplates] = useState<CustomTemplatesMap>({});
  const [defaultTemplates, setDefaultTemplates] =
    useState<Record<string, TemplateFieldDef[]>>(DOC_TEMPLATE_FIELDS);
  const [selectedTemplateType, setSelectedTemplateType] = useState<DocTypeKey>("paycheck");
  const selectedTemplateTypeRef = useRef<DocTypeKey>("paycheck");
  const [editingTemplateFields, setEditingTemplateFields] = useState<TemplateFieldDef[]>(
    () => DOC_TEMPLATE_FIELDS.paycheck.map((f) => ({ ...f }))
  );
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(false);
  const [autoSyncPreset, setAutoSyncPreset] = useState("360");
  const [customIntervalMin, setCustomIntervalMin] = useState("360");
  const [savingAutoSync, setSavingAutoSync] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [saxoStatus, setSaxoStatus] = useState<{
    configured: boolean;
    env: string;
    connected: boolean;
    needsReauth: boolean;
    lastSyncedAt: string | null;
    accountCount: number;
    positionCount: number;
  } | null>(null);

  const showMsg = useCallback(
    (tone: "success" | "error", text: string) => {
      setStatusMsg({ tone, text });
      toast({ title: text, tone });
    },
    [toast]
  );

  const load = useCallback(async () => {
    const [res, aiRes, docRes, saxoRes] = await Promise.all([
      fetch("/api/settings"),
      fetch("/api/ai/status"),
      fetch("/api/documents/settings"),
      fetch("/api/saxo/status").catch(() => null),
    ]);
    if (saxoRes && saxoRes.ok) {
      setSaxoStatus(await saxoRes.json());
    }
    let installedModels: string[] = [];
    if (res.ok) {
      const sData: SettingsData = await res.json();
      setSettings(sData);
      if (sData.bankAutoSync) {
        setAutoSyncEnabled(sData.bankAutoSync.enabled);
        const mins = sData.bankAutoSync.intervalMinutes;
        const isPreset = AUTO_SYNC_PRESET_OPTIONS.some((o) => Number(o.value) === mins);
        setAutoSyncPreset(isPreset ? String(mins) : "custom");
        setCustomIntervalMin(String(mins));
      }
    }
    if (aiRes.ok) {
      const aiData = await aiRes.json();
      setAiStatus(aiData);
      setOllamaUrlInput(aiData?.url || aiData?.defaultUrl || "http://127.0.0.1:11434");
      installedModels = Array.isArray(aiData?.models) ? aiData.models : [];
    }
    if (docRes.ok) {
      const ds = await docRes.json();
      setBlocklistText((ds.piiBlocklist || []).join("\n"));
      const resolvedRedactionModel =
        installedModels.length > 0 && !installedModels.includes(ds.redactionModel)
          ? installedModels[0]
          : ds.redactionModel || installedModels[0] || "";
      setRedactionModelInput(resolvedRedactionModel);

      const loadedCustom: CustomTemplatesMap = ds.customTemplates || {};
      const loadedDefaults: Record<string, TemplateFieldDef[]> =
        ds.defaultTemplates || DOC_TEMPLATE_FIELDS;
      setCustomTemplates(loadedCustom);
      setDefaultTemplates(loadedDefaults);
      const currentType = selectedTemplateTypeRef.current;
      const activeList =
        loadedCustom[currentType] || loadedDefaults[currentType] || loadedDefaults.other || [];
      setEditingTemplateFields(activeList.map((f) => ({ ...f })));
    }
  }, []);

  function handleSelectTemplateType(nextType: DocTypeKey) {
    selectedTemplateTypeRef.current = nextType;
    setSelectedTemplateType(nextType);
    const activeList =
      customTemplates[nextType] || defaultTemplates[nextType] || defaultTemplates.other || [];
    setEditingTemplateFields(activeList.map((f) => ({ ...f })));
  }

  async function handleSaveTemplateFields(e: React.FormEvent) {
    e.preventDefault();
    if (savingTemplate) return;
    const usedKeys = new Set<string>();
    const prepared: TemplateFieldDef[] = [];

    for (const field of editingTemplateFields) {
      const label = field.label.trim();
      if (!label) continue;
      let key = field.key.trim();
      if (!key || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key) || usedKeys.has(key)) {
        key = slugifyFieldKey(label, usedKeys);
      }
      usedKeys.add(key);
      prepared.push({
        key,
        label,
        hint: field.hint.trim(),
      });
    }

    if (prepared.length === 0) {
      showMsg("error", "Add at least one field label before saving.");
      return;
    }

    setSavingTemplate(true);
    try {
      const res = await fetch("/api/documents/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customTemplates: {
            [selectedTemplateType]: prepared,
          },
        }),
      });
      if (res.ok) {
        const ds = await res.json();
        const nextCustom: CustomTemplatesMap = ds.customTemplates || {};
        setCustomTemplates(nextCustom);
        setEditingTemplateFields(
          (nextCustom[selectedTemplateType] || prepared).map((f: TemplateFieldDef) => ({ ...f }))
        );
        showMsg("success", `Saved custom "${selectedTemplateType}" document template.`);
      } else {
        showMsg("error", "Failed to save document template.");
      }
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleResetTemplateType() {
    if (savingTemplate) return;
    setSavingTemplate(true);
    try {
      const res = await fetch("/api/documents/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetDocType: selectedTemplateType }),
      });
      if (res.ok) {
        const ds = await res.json();
        const nextCustom: CustomTemplatesMap = ds.customTemplates || {};
        const nextDefaults: Record<string, TemplateFieldDef[]> =
          ds.defaultTemplates || DOC_TEMPLATE_FIELDS;
        setCustomTemplates(nextCustom);
        setDefaultTemplates(nextDefaults);
        const resetList = nextDefaults[selectedTemplateType] || nextDefaults.other || [];
        setEditingTemplateFields(resetList.map((f) => ({ ...f })));
        showMsg("success", `Reset "${selectedTemplateType}" template to built-in defaults.`);
      } else {
        showMsg("error", "Failed to reset document template.");
      }
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleSaveDocSettings(e: React.FormEvent) {
    e.preventDefault();
    const terms = blocklistText
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const res = await fetch("/api/documents/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        piiBlocklist: terms,
        redactionModel: redactionModelInput.trim() || undefined,
      }),
    });
    if (res.ok) {
      showMsg("success", "Document privacy & local parser settings saved.");
      load();
    } else {
      showMsg("error", "Failed to save document settings.");
    }
  }

  async function handleSelectModel(model: string) {
    const res = await fetch("/api/ai/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model }),
    });
    if (res.ok) {
      showMsg("success", `Local AI model switched to ${model}.`);
      load();
    }
  }

  async function handleSaveOllamaUrl(e: React.FormEvent) {
    e.preventDefault();
    if (savingOllamaUrl) return;
    setSavingOllamaUrl(true);
    try {
      const res = await fetch("/api/ai/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: ollamaUrlInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        showMsg("error", data.error || "Invalid inference server URL.");
        return;
      }
      await load();
      if (data.available) {
        const modelCount = (data.models || []).length;
        showMsg(
          "success",
          `Connected to ${data.url} (${modelCount} ${modelCount === 1 ? "model" : "models"} found).`
        );
      } else {
        showMsg("error", `Saved ${data.url} — server currently unreachable.`);
      }
    } finally {
      setSavingOllamaUrl(false);
    }
  }

  async function handleResetOllamaUrl() {
    if (savingOllamaUrl) return;
    setSavingOllamaUrl(true);
    try {
      const res = await fetch("/api/ai/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetUrl: true }),
      });
      if (res.ok) {
        const data = await res.json();
        await load();
        showMsg("success", `Reset inference URL to default (${data.url}).`);
      }
    } finally {
      setSavingOllamaUrl(false);
    }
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

  async function handleRefreshFx() {
    await refreshFx();
    await load();
    showMsg("success", "ECB exchange rates refreshed.");
  }

  async function saveAutoSync(patch: { enabled?: boolean; intervalMinutes?: number }) {
    setSavingAutoSync(true);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_bank_auto_sync", ...patch }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showMsg("error", data?.error || "Failed to update automatic bank sync settings.");
        await load();
        return;
      }
      const nextCfg: AutoSyncStatus | undefined = data?.bankAutoSync;
      if (nextCfg) {
        setSettings((prev) => (prev ? { ...prev, bankAutoSync: nextCfg } : prev));
        setAutoSyncEnabled(nextCfg.enabled);
        const mins = nextCfg.intervalMinutes;
        const isPreset = AUTO_SYNC_PRESET_OPTIONS.some((o) => Number(o.value) === mins);
        setAutoSyncPreset(isPreset ? String(mins) : "custom");
        setCustomIntervalMin(String(mins));
      }
      showMsg(
        "success",
        patch.enabled === false
          ? "Automatic bank sync paused."
          : "Automatic bank sync schedule updated."
      );
    } finally {
      setSavingAutoSync(false);
    }
  }

  async function handleSyncNow() {
    if (syncingNow) return;
    setSyncingNow(true);
    try {
      const saxoReady = Boolean(saxoStatus?.connected && !saxoStatus.needsReauth);
      const [ebRes, saxoRes] = await Promise.all([
        fetch("/api/enable-banking/sync", { method: "POST" }),
        saxoReady ? fetch("/api/saxo/sync", { method: "POST" }) : Promise.resolve(null),
      ]);
      const ebData = await ebRes.json().catch(() => null);
      const saxoData = saxoRes ? await saxoRes.json().catch(() => null) : null;

      const parts: string[] = [];
      if (ebData?.syncedConnections > 0) {
        const count = ebData.syncedConnections;
        parts.push(
          `Synced ${count} ${count === 1 ? "bank" : "banks"} (+${ebData.newTransactions ?? 0} tx)`
        );
      }
      if (saxoRes?.ok && saxoData) {
        parts.push(
          `Saxo: ${saxoData.syncedAccounts ?? 0} ${
            saxoData.syncedAccounts === 1 ? "account" : "accounts"
          }, ${saxoData.syncedPositions ?? 0} positions`
        );
      }

      if (parts.length > 0) {
        showMsg("success", `${parts.join(" · ")}.`);
      } else {
        showMsg(
          ebRes.ok && (!saxoRes || saxoRes.ok) ? "success" : "error",
          saxoData?.error ||
            ebData?.message ||
            ebData?.errors?.[0] ||
            "No active bank or Saxo connections to sync."
        );
      }
      await load();
    } finally {
      setSyncingNow(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "change_password",
        currentPassword,
        password: newPassword,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      showMsg("success", "Dashboard password updated.");
      setCurrentPassword("");
      setNewPassword("");
    } else {
      showMsg("error", data.error || "Failed to update password.");
    }
  }

  async function handleClearData() {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear_data", confirm: "DELETE" }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok) {
      showMsg("success", "All financial data cleared.");
      await load();
    } else {
      showMsg("error", data?.error || "Failed to clear financial data.");
    }
  }

  return (
    <AppShell title="Settings & Security" subtitle="Currencies, Enable Banking status, LAN protection, and backups">
      <div className="space-y-6 max-w-3xl">
        {statusMsg && (
          <Alert
            variant={statusMsg.tone === "error" ? "destructive" : "default"}
            className={
              statusMsg.tone === "success"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : undefined
            }
          >
            <AlertDescription className="text-xs">{statusMsg.text}</AlertDescription>
          </Alert>
        )}

        <Tabs defaultValue="general" className="space-y-4">
          <TabsList className="w-full sm:w-auto flex-wrap h-auto gap-1">
            <TabsTrigger value="general" className="px-3 py-1.5 text-xs">
              General &amp; Banks
            </TabsTrigger>
            <TabsTrigger value="ai" className="px-3 py-1.5 text-xs">
              Local AI
            </TabsTrigger>
            <TabsTrigger value="vault" className="px-3 py-1.5 text-xs">
              Document Vault
            </TabsTrigger>
            <TabsTrigger value="security" className="px-3 py-1.5 text-xs">
              Security &amp; Backup
            </TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Multi-Currency &amp; ECB FX</CardTitle>
            <CardDescription className="text-xs">
              Active rate:{" "}
              <span className="font-mono text-foreground">
                {(() => {
                  const pairRate =
                    (fxRates[secondaryCurrency] || 1) / (fxRates[displayCurrency] || 1);
                  return `1 ${displayCurrency} = ${pairRate.toFixed(pairRate >= 10 ? 2 : 5)} ${secondaryCurrency}`;
                })()}
              </span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="primary-currency" className="text-xs font-medium text-foreground block">
                  Primary Display Currency
                </label>
                <NativeSelect
                  id="primary-currency"
                  value={displayCurrency}
                  onChange={(e) => {
                    const next = e.target.value as CurrencyCode;
                    void setDisplayCurrency(next);
                    showMsg("success", `Primary currency set to ${next}.`);
                  }}
                >
                  {SUPPORTED_CURRENCIES.map((curr) => (
                    <option key={curr} value={curr}>
                      {CURRENCY_META[curr].label}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="secondary-currency" className="text-xs font-medium text-foreground block">
                  Header Quick-Toggle Currency
                </label>
                <NativeSelect
                  id="secondary-currency"
                  value={secondaryCurrency}
                  onChange={(e) => {
                    const next = e.target.value as CurrencyCode;
                    void setSecondaryCurrency(next);
                    showMsg("success", `Quick-toggle currency set to ${next}.`);
                  }}
                >
                  {SUPPORTED_CURRENCIES.filter((c) => c !== displayCurrency).map((curr) => (
                    <option key={curr} value={curr}>
                      {CURRENCY_META[curr].label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            <Button
              size="sm"
              variant="secondary"
              onClick={handleRefreshFx}
              className="gap-1.5 text-emerald-600 dark:text-emerald-400"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh ECB Rates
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
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-4 border-t border-border/70 pt-4">
              <div className="space-y-0.5">
                <div className="text-xs font-medium text-foreground">Automatic Bank &amp; Saxo Sync</div>
                <p className="text-xs text-muted-foreground">
                  Syncs Enable Banking &amp; Saxo in the background and keeps Saxo tokens alive while unlocked (PSD2 banks allow ~4/day).
                </p>
              </div>
              <Switch
                checked={autoSyncEnabled}
                disabled={savingAutoSync}
                aria-label="Toggle automatic bank sync"
                onCheckedChange={(checked) => {
                  setAutoSyncEnabled(checked);
                  void saveAutoSync({ enabled: checked });
                }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div className="space-y-1">
                <label
                  htmlFor="bank-auto-sync-freq"
                  className="text-xs font-medium text-foreground block"
                >
                  Sync Frequency
                </label>
                <NativeSelect
                  id="bank-auto-sync-freq"
                  value={autoSyncPreset}
                  disabled={savingAutoSync}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setAutoSyncPreset(nextVal);
                    if (nextVal !== "custom") {
                      setCustomIntervalMin(nextVal);
                      void saveAutoSync({ intervalMinutes: Number(nextVal) });
                    }
                  }}
                >
                  {AUTO_SYNC_PRESET_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  <option value="custom">Custom interval (minutes)...</option>
                </NativeSelect>
              </div>

              {autoSyncPreset === "custom" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = Number(customIntervalMin);
                    if (!Number.isFinite(parsed) || parsed < 15 || parsed > 10080) {
                      showMsg("error", "Enter a custom interval between 15 and 10080 minutes.");
                      return;
                    }
                    void saveAutoSync({ intervalMinutes: parsed });
                  }}
                  className="flex items-end gap-2"
                >
                  <div className="flex-1 space-y-1">
                    <label
                      htmlFor="bank-auto-sync-custom"
                      className="text-xs font-medium text-foreground block"
                    >
                      Custom minutes (15–10080)
                    </label>
                    <Input
                      id="bank-auto-sync-custom"
                      type="number"
                      min={15}
                      max={10080}
                      step={5}
                      value={customIntervalMin}
                      onChange={(e) => setCustomIntervalMin(e.target.value)}
                      className="h-9 tabular-nums"
                    />
                  </div>
                  <Button
                    type="submit"
                    size="sm"
                    variant="secondary"
                    disabled={savingAutoSync}
                    className="h-9 text-xs"
                  >
                    Save
                  </Button>
                </form>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <div className="flex items-start gap-2 min-w-0">
                <Clock className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div>
                    Last auto-sync:{" "}
                    <span className="font-medium text-foreground">
                      {settings?.bankAutoSync?.lastRunAt
                        ? new Date(settings.bankAutoSync.lastRunAt).toLocaleString(undefined, {
                            dateStyle: "short",
                            timeStyle: "short",
                          })
                        : "Never"}
                    </span>
                    {settings?.bankAutoSync?.lastResult && (
                      <span className="ml-1.5 tabular-nums">
                        ({settings.bankAutoSync.lastResult.syncedConnections}{" "}
                        {settings.bankAutoSync.lastResult.syncedConnections === 1 ? "bank" : "banks"}
                        , +{settings.bankAutoSync.lastResult.newTransactions} tx
                        {typeof settings.bankAutoSync.lastResult.saxoSyncedAccounts === "number"
                          ? `, Saxo ${settings.bankAutoSync.lastResult.saxoSyncedAccounts} acc / ${
                              settings.bankAutoSync.lastResult.saxoSyncedPositions ?? 0
                            } pos`
                          : ""}
                        )
                      </span>
                    )}
                  </div>
                  {autoSyncEnabled && settings?.bankAutoSync?.nextRunAt && (
                    <div>
                      Next scheduled:{" "}
                      <span className="font-medium text-foreground">
                        {new Date(settings.bankAutoSync.nextRunAt).toLocaleString(undefined, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </span>
                    </div>
                  )}
                  {settings?.bankAutoSync?.lastResult?.errors?.length ? (
                    <div className="text-rose-600 dark:text-rose-400">
                      {settings.bankAutoSync.lastResult.errors[0]}
                    </div>
                  ) : null}
                </div>
              </div>

              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={syncingNow}
                onClick={handleSyncNow}
                className="gap-1.5 h-8 text-xs shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingNow ? "animate-spin" : ""}`} />
                {syncingNow ? "Syncing..." : "Sync Now"}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="text-sm flex items-center gap-2">
                Saxo Bank OpenAPI (Read-Only)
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
                    : saxoStatus?.configured
                    ? "Configured"
                    : "Not Configured"}
                </Badge>
              </CardTitle>
              <CardDescription className="text-xs">
                {saxoStatus?.connected
                  ? `${saxoStatus.accountCount} accounts, ${saxoStatus.positionCount} open positions synced.`
                  : "Set SAXO_APP_KEY and SAXO_APP_SECRET in .env to read balances and holdings from Saxo."}
              </CardDescription>
            </div>
            <Link
              href="/wealth"
              className={buttonVariants({ variant: "outline", size: "sm", className: "shrink-0 text-xs" })}
            >
              Manage on Wealth
            </Link>
          </CardHeader>
        </Card>
          </TabsContent>

          <TabsContent value="ai" className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center justify-between">
              Local AI Model (Ollama)
              <Badge variant={aiStatus?.available ? "default" : "secondary"}>
                {aiStatus?.available ? "Online" : "Offline"}
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs">
              Configure the Ollama server endpoint (local or another LAN IP) and model used for AI Advisor, merchant classification, and Document Vault parsing.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleSaveOllamaUrl} className="space-y-1.5">
              <label className="text-xs font-medium text-foreground block">
                Local Inference API URL
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={ollamaUrlInput}
                  onChange={(e) => setOllamaUrlInput(e.target.value)}
                  placeholder="http://192.168.1.50:11434"
                  className="h-9 flex-1 min-w-[220px] font-mono text-xs"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  disabled={savingOllamaUrl || !ollamaUrlInput.trim()}
                  className="h-9 text-xs"
                >
                  {savingOllamaUrl ? "Testing..." : "Save & Test"}
                </Button>
                {aiStatus?.isCustomUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingOllamaUrl}
                    onClick={handleResetOllamaUrl}
                    className="h-9 text-xs gap-1.5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </Button>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Default: <code className="font-mono">{aiStatus?.defaultUrl || "http://127.0.0.1:11434"}</code>. Accepts <code className="font-mono">http://</code> or <code className="font-mono">https://</code> base URLs (e.g. <code className="font-mono">http://192.168.1.50:11434</code>).
              </p>
            </form>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground block">
                Default Model (Chat &amp; Classification)
              </label>
              {aiStatus?.models.length ? (
                <NativeSelect
                  value={aiStatus.selectedModel}
                  onChange={(e) => handleSelectModel(e.target.value)}
                  className="w-auto min-w-[200px]"
                >
                  {aiStatus.models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </NativeSelect>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Active model: <code className="font-mono">{aiStatus?.selectedModel || "smallthinker:3b"}</code>
                </span>
              )}
            </div>
          </CardContent>
        </Card>
          </TabsContent>

          <TabsContent value="vault" className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center justify-between">
              <span className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Document Privacy & Local Parser
              </span>
              <Badge variant={aiStatus?.available ? "default" : "secondary"}>
                {aiStatus?.available ? "Ollama Ready" : "Ollama Offline"}
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs">
              Configure your Personal PII Blocklist (scrubbed locally before any AI sees it) and your local Ollama translator & redactor model.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveDocSettings} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground block">
                  Personal PII Blocklist (one item per line: full name, address, employer, landlord, CPR)
                </label>
                <textarea
                  value={blocklistText}
                  onChange={(e) => setBlocklistText(e.target.value)}
                  rows={4}
                  placeholder={"Jane Doe\nNørrebrogade 123, 2200 København N\nAcme ApS"}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="space-y-1.5 max-w-sm">
                <label className="text-xs font-medium text-foreground block">
                  Local Translation & Redaction Model (Ollama)
                </label>
                {aiStatus?.models.length ? (
                  <NativeSelect
                    value={redactionModelInput}
                    onChange={(e) => setRedactionModelInput(e.target.value)}
                  >
                    {aiStatus.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  <Input
                    value={redactionModelInput}
                    onChange={(e) => setRedactionModelInput(e.target.value)}
                    placeholder="e.g. mimo-v2.6:9b"
                  />
                )}
              </div>

              <Button type="submit" size="sm" className="bg-primary text-primary-foreground hover:bg-primary/90 font-medium">
                Save Document Privacy Settings
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center justify-between">
              <span className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Document Templates
              </span>
              {Boolean(customTemplates[selectedTemplateType]?.length) && (
                <Badge variant="outline" className="text-[11px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
                  Customized
                </Badge>
              )}
            </CardTitle>
            <CardDescription className="text-xs">
              Customize which Structured Template fields Step 3 extracts for each document type. Leave Hint optional to guide Ollama.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveTemplateFields} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-foreground">
                    Document Type:
                  </label>
                  <NativeSelect
                    value={selectedTemplateType}
                    onChange={(e) => handleSelectTemplateType(e.target.value as DocTypeKey)}
                    className="h-8 w-auto px-2.5 text-xs"
                  >
                    {DOC_TYPE_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {key}
                        {customTemplates[key]?.length ? " (Customized)" : ""}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setEditingTemplateFields((prev) => [
                      ...prev,
                      { key: "", label: "", hint: "" },
                    ])
                  }
                  className="h-8 text-xs gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Field
                </Button>
              </div>

              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {editingTemplateFields.map((field, idx) => (
                  <div key={`${selectedTemplateType}-${idx}`} className="flex items-center gap-2">
                    <Input
                      value={field.label}
                      placeholder="Field label (e.g. Gross Pay)"
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditingTemplateFields((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, label: val } : item))
                        );
                      }}
                      className="h-8 text-xs flex-1"
                    />
                    <Input
                      value={field.hint}
                      placeholder="Optional hint (e.g. Numeric major units)"
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditingTemplateFields((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, hint: val } : item))
                        );
                      }}
                      className="h-8 text-xs flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setEditingTemplateFields((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="h-8 w-8 p-0 text-rose-500 hover:bg-rose-500/10"
                      aria-label="Remove template field"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingTemplate}
                  className="bg-primary text-primary-foreground hover:bg-primary/90 font-medium text-xs"
                >
                  {savingTemplate ? "Saving..." : "Save Template"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingTemplate || !customTemplates[selectedTemplateType]?.length}
                  onClick={handleResetTemplateType}
                  className="text-xs gap-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset to Defaults
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
          </TabsContent>

          <TabsContent value="security" className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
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
              <form onSubmit={handleChangePassword} className="flex flex-wrap gap-2">
                <Input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className="flex-1 min-w-[160px]"
                />
                <Input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="flex-1 min-w-[180px]"
                />
                <Button type="submit" className="bg-primary text-primary-foreground hover:bg-primary/90 font-medium">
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
              onClick={() => setConfirmClearOpen(true)}
              className="gap-2"
            >
              <RotateCcw className="h-4 w-4" />
              Clear All Financial Data
            </Button>
          </CardContent>
        </Card>
          </TabsContent>
        </Tabs>
      </div>

      <ConfirmDialog
        open={confirmClearOpen}
        onOpenChange={setConfirmClearOpen}
        title="Clear All Financial Data?"
        description="This permanently deletes all accounts, transactions, budgets, recurring items, goals, holdings, bank connections, and Document Vault files. This cannot be undone."
        confirmLabel="Wipe All Data"
        requireText="DELETE"
        onConfirm={handleClearData}
      />
    </AppShell>
  );
}
