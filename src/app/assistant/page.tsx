"use client";

import React, { useEffect, useRef, useState } from "react";
import { Sparkles, Send, Bot, User, Loader2, Square } from "lucide-react";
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
  "How much did spare-change roundups save me this month?",
  "Compare my expenses against my income and savings rate.",
  "Which recurring bills are coming up next?",
];

export default function AssistantPage() {
  const { displayCurrency } = useCurrency();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [streamingStarted, setStreamingStarted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!loading || streamingStarted) return;
    const timer = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [loading, streamingStarted]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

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

  function stopStreaming() {
    abortRef.current?.abort();
  }

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const nextMessages: ChatMessage[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);
    setStreamingStarted(false);
    setElapsedSec(0);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages, displayCurrency, stream: true }),
        signal: controller.signal,
      });

      const contentType = res.headers.get("content-type") || "";
      if (res.ok && contentType.includes("text/plain") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let assembled = "";
        let appended = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          if (!chunk) continue;
          assembled += chunk;
          if (!appended) {
            appended = true;
            setStreamingStarted(true);
            setMessages([...nextMessages, { role: "assistant", content: assembled }]);
          } else {
            setMessages([...nextMessages, { role: "assistant", content: assembled }]);
          }
        }
        const tail = decoder.decode();
        if (tail) {
          assembled += tail;
          setMessages([...nextMessages, { role: "assistant", content: assembled }]);
        } else if (!appended) {
          setMessages([
            ...nextMessages,
            { role: "assistant", content: "No response from local model." },
          ]);
        }
      } else {
        const data = await res.json().catch(() => null);
        setMessages([
          ...nextMessages,
          {
            role: "assistant",
            content: data?.reply || data?.error || "No response received.",
          },
        ]);
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.role === "assistant" && prev.length > nextMessages.length) {
            return prev;
          }
          return [...nextMessages, { role: "assistant", content: "Generation stopped." }];
        });
      } else {
        setMessages([
          ...nextMessages,
          { role: "assistant", content: "Failed to reach the local AI endpoint." },
        ]);
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
      setStreamingStarted(false);
      setElapsedSec(0);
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
            <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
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
              <Bot className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Monolith Local Advisor
            </CardTitle>
          </CardHeader>

          <CardContent className="flex-1 flex flex-col justify-between p-4 gap-4">
            <div className="flex-1 space-y-4 overflow-y-auto max-h-[420px] pr-1">
              {messages.length === 0 ? (
                <div className="py-10 space-y-4 text-center">
                  <div className="text-sm text-muted-foreground">
                    Ask anything about your accounts, budgets, roundups, or cash flow.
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
                      <div className="h-7 w-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5">
                        <Bot className="h-4 w-4" />
                      </div>
                    )}
                    <div
                      className={`rounded-xl px-4 py-2.5 text-sm max-w-[82%] whitespace-pre-wrap break-words leading-relaxed ${
                        m.role === "user"
                          ? "bg-primary text-primary-foreground font-medium"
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

              {loading && !streamingStarted && (
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 max-w-[82%]">
                  <div className="flex items-center justify-between gap-4 text-xs">
                    <span className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-medium">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Thinking with {aiStatus?.selectedModel || "local LLM"}...
                    </span>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {elapsedSec}s
                    </span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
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
                aria-label="Ask your local AI financial advisor"
                placeholder="Ask a question about your finances..."
                disabled={loading}
              />
              {loading ? (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={stopStreaming}
                  className="font-semibold gap-1.5"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop
                </Button>
              ) : (
                <Button
                  type="submit"
                  disabled={!input.trim()}
                  className="font-semibold gap-1.5"
                >
                  <Send className="h-4 w-4" />
                  Ask
                </Button>
              )}
            </form>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
