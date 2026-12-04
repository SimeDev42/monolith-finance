"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export type ToastTone = "default" | "success" | "error";

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
}

interface ToastItem extends ToastInput {
  id: number;
  tone: ToastTone;
}

interface ToastContextValue {
  toast: (input: ToastInput) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue>({
  toast: () => {},
  dismiss: () => {},
});

const MAX_VISIBLE_TOASTS = 3;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    ({ title, description, tone = "default" }: ToastInput) => {
      const id = nextIdRef.current++;
      setToasts((prev) => {
        const next = [...prev, { id, title, description, tone }];
        if (next.length <= MAX_VISIBLE_TOASTS) return next;
        const removed = next.slice(0, next.length - MAX_VISIBLE_TOASTS);
        for (const r of removed) {
          const t = timersRef.current.get(r.id);
          if (t) {
            clearTimeout(t);
            timersRef.current.delete(r.id);
          }
        }
        return next.slice(-MAX_VISIBLE_TOASTS);
      });

      const durationMs = tone === "error" ? 5500 : 4000;
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-relevant="additions text"
        className="fixed bottom-4 right-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 pointer-events-none"
      >
        {toasts.map((item) => {
          const Icon =
            item.tone === "success"
              ? CheckCircle2
              : item.tone === "error"
                ? AlertCircle
                : Info;
          const toneRing =
            item.tone === "success"
              ? "border-emerald-500/35"
              : item.tone === "error"
                ? "border-rose-500/40"
                : "border-border";
          const iconTone =
            item.tone === "success"
              ? "text-emerald-600 dark:text-emerald-400"
              : item.tone === "error"
                ? "text-rose-600 dark:text-rose-400"
                : "text-cyan-600 dark:text-cyan-400";

          return (
            <div
              key={item.id}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-card px-3.5 py-2.5 text-card-foreground shadow-lg transition-[opacity,transform] duration-200 ${toneRing}`}
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconTone}`} />
              <div className="min-w-0 flex-1 text-xs leading-relaxed">
                <p className="font-medium text-foreground">{item.title}</p>
                {item.description && (
                  <p className="mt-0.5 text-muted-foreground break-words">{item.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="Dismiss notification"
                className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
