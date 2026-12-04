"use client";

import React, { useEffect, useState } from "react";
import { Sparkles, CheckCircle2, ArrowRight, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { NativeSelect } from "@/components/ui/native-select";
import { useCurrency } from "./CurrencyContext";

interface InterviewQuestion {
  clusterKey: string;
  sampleMerchant: string;
  sampleDescription: string;
  transactionIds: number[];
  count: number;
  formattedTotal: string;
  firstDate: string;
  lastDate: string;
  isIncome: boolean;
  hasLateMonthPayday: boolean;
  questionText: string;
  suggestedName: string;
  suggestedCategoryId: number | null;
  suggestedIsTransfer: boolean;
  suggestedReason: string;
}

interface CategoryOpt {
  id: number;
  name: string;
  type: string;
}

export function TransactionInterviewModal({
  open,
  onOpenChange,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted: () => void;
}) {
  const { displayCurrency } = useCurrency();
  const [scanning, setScanning] = useState(false);
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [categories, setCategories] = useState<CategoryOpt[]>([]);
  const [index, setIndex] = useState(0);
  const [summaryMsg, setSummaryMsg] = useState<string | null>(null);

  // Editable fields for current question
  const [cleanName, setCleanName] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [isTransfer, setIsTransfer] = useState(false);
  const [countNextMonth, setCountNextMonth] = useState(false);
  const [rememberRule, setRememberRule] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setScanning(true);
      setIndex(0);
      setSummaryMsg(null);
      fetch("/api/ai/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "scan", displayCurrency, useLlm: true }),
      })
        .then((r) => r.json())
        .then((data) => {
          if (!active) return;
          setQuestions(data.questions || []);
          setCategories(data.categories || []);
          if ((data.autoMatchedCount || 0) > 0 || (data.transfersMarkedCount || 0) > 0) {
            const matched = data.autoMatchedCount || 0;
            const transfers = data.transfersMarkedCount || 0;
            setSummaryMsg(
              `Auto-matched ${matched} ${matched === 1 ? "transaction" : "transactions"} and paired ${transfers} ${transfers === 1 ? "transfer/roundup" : "transfers/roundups"}.`
            );
          }
        })
        .finally(() => {
          if (active) setScanning(false);
        });
    });
    return () => {
      active = false;
    };
  }, [open, displayCurrency]);

  const current = questions[index];

  useEffect(() => {
    if (!current) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setCleanName(current.suggestedName);
      setCategoryId(current.suggestedCategoryId ? String(current.suggestedCategoryId) : "");
      setNotes("");
      setIsTransfer(current.suggestedIsTransfer);
      setCountNextMonth(current.hasLateMonthPayday);
      setRememberRule(true);
    });
    return () => {
      active = false;
    };
  }, [current]);

  async function handleSaveNext(e: React.FormEvent) {
    e.preventDefault();
    if (!current) return;
    setSaving(true);
    try {
      await fetch("/api/ai/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "answer",
          transactionIds: current.transactionIds,
          clusterKey: current.clusterKey,
          cleanMerchant: cleanName.trim() || current.sampleMerchant,
          categoryId: categoryId ? Number(categoryId) : null,
          notes,
          isTransfer,
          countForNextMonth: countNextMonth,
          rememberRule,
        }),
      });
      if (index + 1 >= questions.length) {
        onCompleted();
        onOpenChange(false);
      } else {
        setIndex((i) => i + 1);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSkip() {
    if (!current) return;
    await fetch("/api/ai/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "dismiss", clusterKey: current.clusterKey }),
    });
    if (index + 1 >= questions.length) {
      onCompleted();
      onOpenChange(false);
    } else {
      setIndex((i) => i + 1);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            Deep Transaction Analysis & Interview
          </DialogTitle>
          <DialogDescription>
            Answer a few quick questions so your monthly income & spending dashboards are 100% accurate.
          </DialogDescription>
        </DialogHeader>

        {scanning ? (
          <div className="py-10 space-y-4 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-600 dark:text-emerald-400 mx-auto" />
            <div className="text-sm font-medium">Scanning your ledger & clustering merchants...</div>
            <p className="text-xs text-muted-foreground">
              Pairing internal transfers, checking spare-change roundups, and preparing questions.
            </p>
          </div>
        ) : questions.length === 0 ? (
          <div className="py-8 text-center space-y-3">
            <CheckCircle2 className="h-10 w-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
            <div className="text-sm font-semibold">All transactions look clean and categorized!</div>
            {summaryMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{summaryMsg}</p>}
            <Button
              onClick={() => {
                onCompleted();
                onOpenChange(false);
              }}
              className="font-semibold"
            >
              Done
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSaveNext} className="space-y-4">
            {summaryMsg && (
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                {summaryMsg}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>
                  Question {index + 1} of {questions.length}
                </span>
                <span>{Math.round(((index + 1) / questions.length) * 100)}%</span>
              </div>
              <Progress value={((index + 1) / questions.length) * 100} className="h-1.5" />
            </div>

            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{current.count} tx</Badge>
                <Badge variant={current.isIncome ? "default" : "outline"} className="font-mono">
                  {current.formattedTotal}
                </Badge>
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400">{current.suggestedReason}</span>
              </div>
              <p className="text-sm font-medium leading-snug">{current.questionText}</p>
              {current.sampleDescription && (
                <p className="text-xs text-muted-foreground font-mono truncate">
                  Desc: {current.sampleDescription}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Clean Name</Label>
                <Input
                  required
                  value={cleanName}
                  onChange={(e) => setCleanName(e.target.value)}
                  placeholder="e.g. Shared Groceries, Rent..."
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Category</Label>
                <NativeSelect
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.type})
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Context / Notes (optional)</Label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Padel with friends, split bill..."
              />
            </div>

            <div className="space-y-2.5 pt-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Mark as internal transfer (exclude from spending/income)</span>
                <Switch checked={isTransfer} onCheckedChange={setIsTransfer} />
              </div>

              {current.hasLateMonthPayday && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Count late-month payday toward upcoming month (M+1)</span>
                  <Switch checked={countNextMonth} onCheckedChange={setCountNextMonth} />
                </div>
              )}

              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  Remember rule & apply to all {current.count} matching {current.count === 1 ? "transaction" : "transactions"}
                </span>
                <Switch checked={rememberRule} onCheckedChange={setRememberRule} />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <Button type="button" variant="ghost" size="sm" onClick={handleSkip}>
                Skip
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className="font-semibold gap-1.5"
              >
                {saving ? "Saving..." : index + 1 >= questions.length ? "Finish" : "Save & Next"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
