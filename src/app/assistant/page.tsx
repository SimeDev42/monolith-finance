"use client";

import React, { useEffect, useState } from "react";
import { Sparkles, Send, Bot, User, Loader2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { AppShell } from "@/components/AppShell";
import { useCurrency } from "@/components/CurrencyContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const SUGGESTIONS = [
  "Where am I spending the most in the last 30 days?",
  "How much did Revolut roundups save me this month?",
  "Compare my expenses against my income and savings rate.",
  "Which recurring bills are coming up next?",
];

export default function AssistantPage() {
  const { displayCurrency } = useCurrency();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!loading) {
      setProgress(0);
      setElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSec((s) => s + 1);
      setProgress((p) => (p < 92 ? Math.min(92, p + Math.max(2, (92 - p) * 0.12)) : p));
    }, 500);
    return () => clearInterval(timer);
  }, [loading]);
  const [aiStatus, setAiStatus] = useState<{
    available: boolean;
    selectedModel: string;
    models: string[];
  } | null>(null);

  useEffect(() => {
    fetch("/api/ai/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data && setAiStatus(data))
      .catch(() => {});
  }, []);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const nextMessages: ChatMessage[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages, displayCurrency }),
      });
      const data = await res.json();
      setMessages([
        ...nextMessages,
        {
          role: "assistant",
          content: data.reply || data.error || "No response received.",
        },
      ]);
    } catch {
      setMessages([
        ...nextMessages,
        { role: "assistant", content: "Failed to reach the local AI endpoint." },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell
      title="AI Finance Advisor"
      subtitle="Ask questions about your finances using your local Ollama model (100% private)"
    >
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <span>Grounded in live SQLite data ({displayCurrency})</span>
          </div>
          {aiStatus && (
            <Badge
              variant={aiStatus.available ? "secondary" : "destructive"}
              className="font-mono text-xs"
            >
              {aiStatus.available
                ? `Ollama · ${aiStatus.selectedModel}`
                : `Ollama offline (${aiStatus.selectedModel})`}
            </Badge>
          )}
        </div>

        <Card className="flex flex-col min-h-[520px]">
          <CardHeader className="pb-3 border-b border-border">
            <CardTitle className="text-sm flex items-center gap-2">
              <Bot className="h-4 w-4 text-emerald-400" />
              NordicLedger Local Advisor
            </CardTitle>
          </CardHeader>

          <CardContent className="flex-1 flex flex-col justify-between p-4 gap-4">
            <div className="flex-1 space-y-4 overflow-y-auto max-h-[420px] pr-1">
              {messages.length === 0 ? (
                <div className="py-10 space-y-4 text-center">
                  <div className="text-sm text-muted-foreground">
                    Ask anything about your Danish & Italian accounts, budgets, roundups, or cash flow.
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    {SUGGESTIONS.map((s) => (
                      <Button
                        key={s}
                        variant="outline"
                        size="sm"
                        onClick={() => sendMessage(s)}
                        className="text-xs h-auto py-2"
                      >
                        {s}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`flex gap-3 ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    {m.role === "assistant" && (
                      <div className="h-7 w-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
                        <Bot className="h-4 w-4" />
                      </div>
                    )}
                    <div
                      className={`rounded-xl px-4 py-2.5 text-sm max-w-[82%] whitespace-pre-wrap leading-relaxed ${
                        m.role === "user"
                          ? "bg-emerald-500 text-slate-950 font-medium"
                          : "bg-muted border border-border text-foreground"
                      }`}
                    >
                      {m.content}
                    </div>
                    {m.role === "user" && (
                      <div className="h-7 w-7 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0 mt-0.5">
                        <User className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                ))
              )}

              {loading && (
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-2 max-w-[82%]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-emerald-300 font-medium">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Thinking with {aiStatus?.selectedModel || "local LLM"}...
                    </span>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {Math.floor(elapsedSec / 2)}s
                    </span>
                  </div>
                  <Progress value={progress} className="h-1.5" />
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(input);
              }}
              className="flex gap-2 pt-3 border-t border-border"
            >
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask a question about your finances..."
                disabled={loading}
              />
              <Button
                type="submit"
                disabled={loading || !input.trim()}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold gap-1.5"
              >
                <Send className="h-4 w-4" />
                Ask
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
