"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

function getPasswordStrength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (pw.length === 0) {
    return { score: 0, label: "Minimum 8 characters" };
  }
  if (pw.length < 8) {
    return { score: 1, label: "Minimum 8 characters" };
  }

  let points = 1;
  if (pw.length >= 12) points += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw)) points += 1;
  if (/[^a-zA-Z0-9]/.test(pw)) points += 1;

  const score = Math.min(4, Math.max(1, points)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, string> = {
    1: "Weak",
    2: "Fair",
    3: "Good",
    4: "Strong",
  };
  return { score, label: labels[score] };
}

export default function LoginPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [needsVaultUnlock, setNeedsVaultUnlock] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then((data) => {
        if (data.authenticated && data.vaultUnlocked) {
          router.replace("/");
          return;
        }
        setNeedsVaultUnlock(Boolean(data.authenticated && !data.vaultUnlocked));
        setConfigured(Boolean(data.configured));
      })
      .catch(() => setConfigured(true));
  }, [router]);

  function handleKeyEvent(e: React.KeyboardEvent<HTMLInputElement>) {
    setCapsLock(e.getModifierState("CapsLock"));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (configured === false && password !== confirm) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);
    try {
      const endpoint = configured ? "/api/auth/login" : "/api/auth/setup";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed");
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  }

  const strength = getPasswordStrength(password);
  const passwordsMatch = confirm.length > 0 && password === confirm;
  const passwordsMismatch = confirm.length > 0 && password !== confirm;

  const headingTitle =
    configured === false
      ? "Create your vault password"
      : needsVaultUnlock
      ? "Unlock encryption key"
      : "Unlock Monolith";

  const headingDescription =
    configured === false
      ? "Encrypts your local database and protects LAN access."
      : needsVaultUnlock
      ? "Your session is active, but the server restarted and cleared the in-memory key."
      : "Enter your password to decrypt and open your ledger.";

  const strengthSegmentColor =
    strength.score <= 1
      ? "bg-destructive/80"
      : strength.score === 2
      ? "bg-amber-500/80"
      : "bg-emerald-500";

  return (
    <div className="min-h-dvh grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] bg-background text-foreground">
      {/* Left architectural ledger panel */}
      <aside className="hidden lg:flex flex-col justify-between relative overflow-hidden border-r border-border bg-sidebar p-10 xl:p-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.045] dark:opacity-[0.06]"
          style={{
            backgroundImage:
              "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
            backgroundSize: "40px 40px",
            maskImage: "radial-gradient(ellipse at 30% 40%, black 20%, transparent 80%)",
            WebkitMaskImage: "radial-gradient(ellipse at 30% 40%, black 20%, transparent 80%)",
          }}
        />

        <div className="relative flex items-center gap-3">
          <div className="h-8 w-8 rounded-lg bg-foreground text-background flex items-center justify-center font-semibold text-sm">
            M
          </div>
          <span className="font-semibold tracking-tight text-sm">Monolith</span>
          <span className="rounded-md border border-border bg-background/60 px-2 py-0.5 font-mono text-[10px] tracking-wider text-muted-foreground">
            LOCAL VAULT
          </span>
        </div>

        <div className="relative max-w-md space-y-6">
          <div className="space-y-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
              ZERO-CLOUD PERSONAL LEDGER
            </p>
            <h1 className="text-3xl xl:text-[2.15rem] font-semibold tracking-tight leading-[1.14]">
              Your finances, encrypted on your own hardware.
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Multi-currency tracking, European bank sync, and local AI analysis — stored in SQLite
              with AES-256-GCM encryption at rest.
            </p>
          </div>

          <dl className="divide-y divide-border/70 border-y border-border/70 text-xs">
            <div className="flex items-center justify-between py-3">
              <dt className="font-mono text-[11px] tracking-wider text-muted-foreground">
                ENCRYPTION
              </dt>
              <dd className="font-medium text-foreground">AES-256-GCM · Memory-only DEK</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="font-mono text-[11px] tracking-wider text-muted-foreground">
                STORAGE
              </dt>
              <dd className="font-medium text-foreground">Local SQLite · Zero telemetry</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="font-mono text-[11px] tracking-wider text-muted-foreground">
                AI ENGINE
              </dt>
              <dd className="font-medium text-foreground">Local Ollama · PII-redacted</dd>
            </div>
          </dl>
        </div>

        <p className="relative font-mono text-[11px] text-muted-foreground/75">
          Self-hosted · Session locks automatically on restart
        </p>
      </aside>

      {/* Right authentication stage */}
      <main className="relative flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <div className="flex lg:hidden items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-foreground text-background flex items-center justify-center font-semibold text-sm">
              M
            </div>
            <span className="font-semibold tracking-tight text-sm">Monolith</span>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="ml-auto h-9 w-9 rounded-lg border border-border/70 bg-card/50 text-muted-foreground hover:text-foreground"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>

        <div className="mx-auto w-full max-w-[380px] my-auto py-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 text-[11px] font-mono text-muted-foreground mb-5">
            {configured === false ? (
              <>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                <span>First-time setup</span>
              </>
            ) : needsVaultUnlock ? (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                <KeyRound className="h-3 w-3 text-amber-500" />
                <span>Vault key locked in memory</span>
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Vault locked</span>
              </>
            )}
          </div>

          <div className="space-y-1.5">
            <h2 className="text-2xl font-semibold tracking-tight">{headingTitle}</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">{headingDescription}</p>
          </div>

          {configured === null ? (
            <div className="mt-7 space-y-4" aria-label="Checking security status">
              <div className="h-4 w-24 rounded-lg bg-muted animate-pulse" />
              <div className="h-11 w-full rounded-lg bg-muted animate-pulse" />
              <div className="h-11 w-full rounded-lg bg-muted animate-pulse" />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-7 space-y-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="password">
                    {configured ? "Password" : "Master password"}
                  </Label>
                  {capsLock && (
                    <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                      Caps Lock is on
                    </span>
                  )}
                </div>

                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    onKeyDown={handleKeyEvent}
                    onKeyUp={handleKeyEvent}
                    required
                    minLength={configured ? 1 : 8}
                    autoComplete={configured ? "current-password" : "new-password"}
                    autoFocus
                    placeholder="••••••••••••"
                    className="h-11 pr-10 bg-card/60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground transition-colors rounded-r-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>

                {configured === false && (
                  <div className="space-y-1.5 pt-1">
                    <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
                      {[1, 2, 3, 4].map((segment) => (
                        <div
                          key={segment}
                          className={`h-1 rounded-full transition-colors ${
                            strength.score >= segment ? strengthSegmentColor : "bg-muted"
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
                      <span>{strength.label}</span>
                      <span>8+ chars</span>
                    </div>
                  </div>
                )}
              </div>

              {configured === false && (
                <div className="space-y-2">
                  <Label htmlFor="confirm">Confirm password</Label>
                  <Input
                    id="confirm"
                    type={showPassword ? "text" : "password"}
                    value={confirm}
                    onChange={(e) => {
                      setConfirm(e.target.value);
                      if (error) setError(null);
                    }}
                    onKeyDown={handleKeyEvent}
                    onKeyUp={handleKeyEvent}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="••••••••••••"
                    className="h-11 bg-card/60"
                  />
                  {passwordsMatch && (
                    <p className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                      <Check className="h-3.5 w-3.5" />
                      <span>Passwords match</span>
                    </p>
                  )}
                  {passwordsMismatch && (
                    <p className="text-xs text-destructive">Passwords do not match</p>
                  )}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <Button
                type="submit"
                disabled={
                  loading ||
                  !password ||
                  (configured === false && (password.length < 8 || password !== confirm))
                }
                className="w-full h-11 font-medium"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{configured ? "Unlocking..." : "Encrypting vault..."}</span>
                  </>
                ) : (
                  <>
                    <span>{configured ? "Unlock Dashboard" : "Create & Unlock Vault"}</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </form>
          )}
        </div>

        <p className="text-center text-xs text-muted-foreground/75">
          {needsVaultUnlock
            ? "Your database stays encrypted at rest with AES-256-GCM"
            : "Local authentication only · Recovery instructions in SECURITY.md"}
        </p>
      </main>
    </div>
  );
}
