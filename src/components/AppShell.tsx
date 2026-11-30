"use client";

import React, { useState } from "react";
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
} from "lucide-react";
import { useCurrency } from "./CurrencyContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/budgets", label: "Budgets", icon: PieChart },
  { href: "/flow", label: "Money Flow", icon: GitFork },
  { href: "/categories", label: "Categories", icon: Tags },
  { href: "/recurring", label: "Recurring", icon: Repeat },
  { href: "/wealth", label: "Wealth & Debt", icon: TrendingUp },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/assistant", label: "AI Advisor", icon: Sparkles },
  { href: "/settings", label: "Settings", icon: Settings },
];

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
  const { displayCurrency, setDisplayCurrency, eurToDkkRate, hideNumbers, toggleHideNumbers } = useCurrency();
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  async function handleSync() {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch("/api/enable-banking/sync", { method: "POST" });
      const data = await res.json();
      if (data.syncedConnections > 0) {
        setSyncMessage(`Synced ${data.syncedConnections} bank(s), +${data.newTransactions} tx`);
      } else {
        setSyncMessage(data.message || "No live banks connected");
      }
      onSynced?.();
    } catch {
      setSyncMessage("Sync failed");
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

  const NavList = ({ onNavigate }: { onNavigate?: () => void }) => (
    <nav className="flex-1 space-y-1">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={`group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
              active
                ? "bg-emerald-500/15 text-emerald-400 shadow-xs ring-1 ring-emerald-500/25"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
            }`}
          >
            <Icon className={`h-4 w-4 ${active ? "text-emerald-400" : "text-muted-foreground group-hover:text-foreground"}`} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-border bg-card/50 px-4 py-6">
        <div className="flex items-center gap-3 px-2 mb-7">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 flex items-center justify-center text-slate-950 font-bold text-lg shadow-sm">
            N
          </div>
          <div>
            <div className="font-semibold tracking-tight text-sm">NordicLedger</div>
            <div className="text-[11px] text-muted-foreground">DK · IT Personal Finance</div>
          </div>
        </div>

        <NavList />

        <div className="pt-4 space-y-3">
          <Separator />
          <div className="px-3 py-2 rounded-lg bg-muted/50 border border-border text-xs text-muted-foreground flex items-center justify-between">
            <span>ECB FX</span>
            <span className="font-mono text-foreground">1 EUR = {eurToDkkRate.toFixed(4)} DKK</span>
          </div>
          <Button
            variant="ghost"
            onClick={handleLock}
            className="w-full justify-start gap-2.5 text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10"
          >
            <Lock className="h-4 w-4" />
            Lock Dashboard
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur-md px-4 sm:px-8 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                <SheetTrigger className="lg:hidden inline-flex items-center justify-center rounded-md border border-input bg-background hover:bg-accent h-9 w-9 cursor-pointer">
                  <Menu className="h-4 w-4" />
                </SheetTrigger>
                <SheetContent side="left" className="w-64 flex flex-col p-4">
                  <SheetHeader className="text-left mb-4">
                    <SheetTitle className="flex items-center gap-2.5 text-base">
                      <span className="h-7 w-7 rounded-lg bg-gradient-to-br from-emerald-400 to-cyan-500 flex items-center justify-center text-slate-950 font-bold text-sm">
                        N
                      </span>
                      NordicLedger
                    </SheetTitle>
                  </SheetHeader>
                  <NavList onNavigate={() => setSheetOpen(false)} />
                  <Separator className="my-3" />
                  <Button
                    variant="ghost"
                    onClick={handleLock}
                    className="justify-start gap-2 text-rose-400"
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

            <div className="flex items-center gap-2.5">
              {syncMessage && (
                <Badge variant="secondary" className="hidden sm:inline-flex font-normal">
                  {syncMessage}
                </Badge>
              )}

              <div className="inline-flex rounded-lg bg-muted p-0.5 border border-border">
                {(["DKK", "EUR"] as const).map((curr) => (
                  <button
                    key={curr}
                    onClick={() => setDisplayCurrency(curr)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                      displayCurrency === curr
                        ? "bg-emerald-500 text-slate-950 shadow-xs"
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
