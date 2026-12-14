"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Landmark,
  ArrowLeftRight,
  PieChart,
  Repeat,
  TrendingUp,
  Target,
  Settings,
  RefreshCw,
  Lock,
  Menu,
  Eye,
  EyeOff,
  Sparkles,
  Tags,
  GitFork,
  FileText,
  Sun,
  Moon,
  ShieldCheck,
  Download,
} from "lucide-react";
import { useCurrency } from "./CurrencyContext";
import { MonolithMark } from "./MonolithMark";
import { useTheme } from "./ThemeProvider";
import { useToast } from "./ToastProvider";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { href: "/", label: "Overview", icon: LayoutDashboard },
      { href: "/accounts", label: "Accounts", icon: Landmark },
      { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
      { href: "/flow", label: "Money Flow", icon: GitFork },
    ],
  },
  {
    label: "Planning",
    items: [
      { href: "/budgets", label: "Budgets", icon: PieChart },
      { href: "/recurring", label: "Recurring", icon: Repeat },
      { href: "/wealth", label: "Wealth & Debt", icon: TrendingUp },
      { href: "/goals", label: "Goals", icon: Target },
      { href: "/categories", label: "Categories", icon: Tags },
    ],
  },
  {
    label: "Intelligence",
    items: [
      { href: "/documents", label: "Documents", icon: FileText },
      { href: "/assistant", label: "AI Advisor", icon: Sparkles },
      { href: "/export", label: "Export", icon: Download },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
] as const;

function SidebarNav({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto pr-0.5">
      {NAV_GROUPS.map((group) => (
        <div key={group.label} className="space-y-1">
          <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/65">
            {group.label}
          </div>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={`group flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-sm transition-colors ${
                  active
                    ? "bg-accent text-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent/50"
                }`}
              >
                <Icon
                  className={`h-4 w-4 transition-colors ${
                    active
                      ? "text-foreground"
                      : "text-muted-foreground group-hover:text-foreground"
                  }`}
                />
                {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function AppShell({
  children,
  title,
  subtitle,
  onSynced,
}: {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  onSynced?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    displayCurrency,
    secondaryCurrency,
    quickCurrencies,
    setDisplayCurrency,
    fxRates,
    hideNumbers,
    toggleHideNumbers,
  } = useCurrency();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [ollamaOnline, setOllamaOnline] = useState<boolean | null>(null);
  const [vaultUnlocked, setVaultUnlocked] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [ollamaRes, authRes] = await Promise.all([
          fetch("/api/ai/status").catch(() => null),
          fetch("/api/auth/status").catch(() => null),
        ]);
        const ollamaData = ollamaRes && ollamaRes.ok ? await ollamaRes.json() : null;
        const authData = authRes && authRes.ok ? await authRes.json() : null;
        if (!active) return;
        setOllamaOnline(typeof ollamaData?.available === "boolean" ? ollamaData.available : false);
        if (authData) {
          const unlocked = Boolean(authData.vaultUnlocked);
          setVaultUnlocked(unlocked);
          if (!unlocked && pathname !== "/login") {
            router.replace("/login");
          }
        }
      } catch {
        // Ignore non-critical status check errors
      }
    })();
    return () => {
      active = false;
    };
  }, [pathname, router]);

  async function handleSync() {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const [res, saxoStatusRes] = await Promise.all([
        fetch("/api/enable-banking/sync", { method: "POST" }),
        fetch("/api/saxo/status").catch(() => null),
      ]);
      const data = await res.json();
      const saxoStatus = saxoStatusRes?.ok ? await saxoStatusRes.json() : null;
      const saxoRes =
        saxoStatus?.connected && !saxoStatus.needsReauth
          ? await fetch("/api/saxo/sync", { method: "POST" }).catch(() => null)
          : null;
      const saxoData = saxoRes?.ok ? await saxoRes.json().catch(() => null) : null;

      const parts: string[] = [];
      if (data.syncedConnections > 0) {
        const count = data.syncedConnections;
        parts.push(`${count} ${count === 1 ? "bank" : "banks"} (+${data.newTransactions} tx)`);
      }
      if (saxoData) {
        parts.push(`Saxo (${saxoData.syncedPositions ?? 0} pos)`);
      }

      if (parts.length > 0) {
        const msg = `Synced ${parts.join(" · ")}`;
        setSyncMessage(msg);
        toast({ title: msg, tone: "success" });
      } else {
        const msg = data.message || "No live banks connected";
        setSyncMessage(msg);
        toast({ title: msg, tone: res.ok ? "default" : "error" });
      }
      onSynced?.();
    } catch {
      setSyncMessage("Sync failed");
      toast({ title: "Bank sync failed", tone: "error" });
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncMessage(null), 4000);
    }
  }

  async function handleLock() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="h-dvh overflow-hidden flex bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col h-full overflow-hidden border-r border-sidebar-border bg-sidebar/95 px-3.5 py-5">
        <div className="flex items-center gap-2.5 px-2.5 mb-6">
          <MonolithMark className="size-8" />
          <div>
            <div className="font-semibold tracking-tight text-sm">Monolith</div>
            <div className="text-[11px] text-muted-foreground">Personal Finance</div>
          </div>
        </div>

        <SidebarNav pathname={pathname} />

        <div className="pt-4 space-y-2.5">
          <Separator />
          <div className="px-3 py-2 rounded-lg bg-muted/50 border border-border text-xs text-muted-foreground flex items-center justify-between gap-2">
            <span>ECB FX</span>
            <span className="font-mono text-foreground tabular-nums truncate">
              {(() => {
                const pairRate =
                  (fxRates[secondaryCurrency] || 1) / (fxRates[displayCurrency] || 1);
                return `1 ${displayCurrency} = ${pairRate.toFixed(pairRate >= 10 ? 2 : 4)} ${secondaryCurrency}`;
              })()}
            </span>
          </div>

          <div className="px-3 py-2 rounded-lg bg-muted/40 border border-border text-[11px] text-muted-foreground flex items-center justify-between gap-2">
            <span className="font-medium">Local AI</span>
            <span
              className="inline-flex items-center gap-1.5"
              title={ollamaOnline ? "Local Ollama online" : "Local Ollama offline"}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  ollamaOnline === null
                    ? "bg-muted-foreground/40"
                    : ollamaOnline
                    ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]"
                    : "bg-muted-foreground/45"
                }`}
              />
              <span>{ollamaOnline === null ? "Checking" : ollamaOnline ? "Ollama Online" : "Ollama Offline"}</span>
            </span>
          </div>

          <div className="px-3 py-2 rounded-lg bg-muted/40 border border-border text-[11px] text-muted-foreground flex items-center justify-between gap-2">
            <span className="font-medium inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-emerald-text)]" />
              Vault
            </span>
            <span
              className={`font-medium ${
                vaultUnlocked === false
                  ? "text-amber-500 dark:text-amber-400"
                  : "text-[var(--accent-emerald-text)]"
              }`}
            >
              {vaultUnlocked === false ? "Locked" : "Encrypted (AES-256)"}
            </span>
          </div>

          <Button
            variant="ghost"
            onClick={handleLock}
            className="w-full justify-start gap-2.5 text-muted-foreground hover:text-rose-500 dark:hover:text-rose-400 hover:bg-rose-500/10"
          >
            <Lock className="h-4 w-4" />
            Lock Dashboard
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-y-auto">
        <header className="sticky top-0 z-30 border-b border-border/80 bg-background/85 backdrop-blur-md px-4 sm:px-8 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                <SheetTrigger
                  aria-label="Open navigation menu"
                  className="lg:hidden inline-flex items-center justify-center rounded-md border border-input bg-background hover:bg-accent h-9 w-9 cursor-pointer"
                >
                  <Menu className="h-4 w-4" />
                </SheetTrigger>
                <SheetContent side="left" className="w-60 flex flex-col p-4">
                  <SheetHeader className="text-left mb-4">
                    <SheetTitle className="flex items-center gap-2.5 text-base">
                      <MonolithMark className="size-7" />
                      Monolith
                    </SheetTitle>
                  </SheetHeader>
                  <SidebarNav pathname={pathname} onNavigate={() => setSheetOpen(false)} />
                  <Separator className="my-3" />
                  <Button
                    variant="ghost"
                    onClick={handleLock}
                    className="justify-start gap-2 text-rose-500 dark:text-rose-400"
                  >
                    <Lock className="h-4 w-4" />
                    Lock Dashboard
                  </Button>
                </SheetContent>
              </Sheet>

              <div>
                <h1 className="text-lg sm:text-xl font-semibold tracking-tight">{title}</h1>
                {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {syncMessage && (
                <Badge variant="secondary" className="hidden sm:inline-flex font-normal">
                  {syncMessage}
                </Badge>
              )}

              <div
                role="group"
                aria-label="Display currency"
                className="inline-flex rounded-lg bg-muted p-0.5 border border-border"
              >
                {quickCurrencies.map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    aria-pressed={displayCurrency === curr}
                    onClick={() => setDisplayCurrency(curr)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      displayCurrency === curr
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {curr}
                  </button>
                ))}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={toggleTheme}
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                className="px-2.5"
              >
                {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={toggleHideNumbers}
                title={hideNumbers ? "Show numbers" : "Hide numbers"}
                aria-label={hideNumbers ? "Show numbers" : "Hide numbers"}
                className="gap-1.5"
              >
                {hideNumbers ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{hideNumbers ? "Show" : "Hide"}</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={handleSync}
                disabled={syncing}
                aria-label={syncing ? "Syncing banks" : "Sync banks"}
                className="gap-2"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">{syncing ? "Syncing..." : "Sync Banks"}</span>
              </Button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
