"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import {
  convertMinorUnits,
  DEFAULT_EUR_DKK_RATE,
  formatMoney,
  type CurrencyCode,
} from "@/lib/finance/currency";

interface CurrencyContextValue {
  displayCurrency: CurrencyCode;
  setDisplayCurrency: (c: CurrencyCode) => Promise<void>;
  eurToDkkRate: number;
  refreshFx: () => Promise<void>;
  hideNumbers: boolean;
  toggleHideNumbers: () => void;
  formatConverted: (
    amountMinor: number,
    sourceCurrency: CurrencyCode,
    opts?: { compact?: boolean; showSign?: boolean }
  ) => string;
  formatNative: (
    amountMinor: number,
    currency: CurrencyCode,
    opts?: { compact?: boolean; showSign?: boolean }
  ) => string;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [displayCurrency, setDisplayCurrencyState] = useState<CurrencyCode>("DKK");
  const [eurToDkkRate, setEurToDkkRate] = useState<number>(DEFAULT_EUR_DKK_RATE);
  const [hideNumbers, setHideNumbers] = useState<boolean>(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("nordicledger_hide_numbers") === "true") {
        setHideNumbers(true);
      }
    } catch {}

    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        if (data.displayCurrency === "EUR" || data.displayCurrency === "DKK") {
          setDisplayCurrencyState(data.displayCurrency);
        }
        if (typeof data.fx?.rate === "number") {
          setEurToDkkRate(data.fx.rate);
        }
      })
      .catch(() => {});
  }, []);

  const setDisplayCurrency = useCallback(async (c: CurrencyCode) => {
    setDisplayCurrencyState(c);
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "set_currency", currency: c }),
    }).catch(() => {});
  }, []);

  const refreshFx = useCallback(async () => {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "refresh_fx" }),
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data.fx?.rate === "number") setEurToDkkRate(data.fx.rate);
    }
  }, []);

  const toggleHideNumbers = useCallback(() => {
    setHideNumbers((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("nordicledger_hide_numbers", String(next));
      } catch {}
      return next;
    });
  }, []);

  const formatConverted = useCallback(
    (
      amountMinor: number,
      sourceCurrency: CurrencyCode,
      opts?: { compact?: boolean; showSign?: boolean }
    ) => {
      if (hideNumbers) return "••••••";
      const converted = convertMinorUnits(amountMinor, sourceCurrency, displayCurrency, eurToDkkRate);
      return formatMoney(converted, displayCurrency, opts);
    },
    [displayCurrency, eurToDkkRate, hideNumbers]
  );

  const formatNative = useCallback(
    (amountMinor: number, currency: CurrencyCode, opts?: { compact?: boolean; showSign?: boolean }) => {
      if (hideNumbers) return "••••••";
      return formatMoney(amountMinor, currency, opts);
    },
    [hideNumbers]
  );

  return (
    <CurrencyContext.Provider
      value={{
        displayCurrency,
        setDisplayCurrency,
        eurToDkkRate,
        refreshFx,
        hideNumbers,
        toggleHideNumbers,
        formatConverted,
        formatNative,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const ctx = useContext(CurrencyContext);
  if (!ctx) throw new Error("useCurrency must be used within CurrencyProvider");
  return ctx;
}
