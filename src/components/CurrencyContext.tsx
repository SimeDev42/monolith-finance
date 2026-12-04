"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import {
  convertMinorUnits,
  DEFAULT_FX_RATES,
  formatMoney,
  isCurrencyCode,
  type CurrencyCode,
  type FxRatesMap,
} from "@/lib/finance/currency";

interface CurrencyContextValue {
  displayCurrency: CurrencyCode;
  secondaryCurrency: CurrencyCode;
  quickCurrencies: [CurrencyCode, CurrencyCode];
  setDisplayCurrency: (c: CurrencyCode) => Promise<void>;
  setSecondaryCurrency: (c: CurrencyCode) => Promise<void>;
  fxRates: FxRatesMap;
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
const HIDE_KEY = "monolith_hide_numbers";
const LEGACY_HIDE_KEY = "nordicledger_hide_numbers";
const DISPLAY_KEY = "monolith_display_currency";
const SECONDARY_KEY = "monolith_secondary_currency";

function persistCurrencyPrefs(primary: CurrencyCode, secondary: CurrencyCode) {
  try {
    localStorage.setItem(DISPLAY_KEY, primary);
    localStorage.setItem(SECONDARY_KEY, secondary);
  } catch {}
}

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const loadedServerRef = useRef(false);
  const [displayCurrency, setDisplayCurrencyState] = useState<CurrencyCode>("EUR");
  const [secondaryCurrency, setSecondaryCurrencyState] = useState<CurrencyCode>("USD");
  const [quickCurrencies, setQuickCurrencies] = useState<[CurrencyCode, CurrencyCode]>([
    "EUR",
    "USD",
  ]);
  const [fxRates, setFxRates] = useState<FxRatesMap>(DEFAULT_FX_RATES);
  const [hideNumbers, setHideNumbers] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const storedHide = localStorage.getItem(HIDE_KEY) ?? localStorage.getItem(LEGACY_HIDE_KEY);
        if (storedHide === "true") {
          setHideNumbers(true);
        }

        const storedPrimary = localStorage.getItem(DISPLAY_KEY);
        const storedSecondary = localStorage.getItem(SECONDARY_KEY);
        if (isCurrencyCode(storedPrimary)) {
          const fallbackSec: CurrencyCode = storedPrimary === "USD" ? "EUR" : "USD";
          const resolvedSec =
            isCurrencyCode(storedSecondary) && storedSecondary !== storedPrimary
              ? storedSecondary
              : fallbackSec;
          setDisplayCurrencyState(storedPrimary);
          setSecondaryCurrencyState(resolvedSec);
          setQuickCurrencies([storedPrimary, resolvedSec]);
        } else if (isCurrencyCode(storedSecondary)) {
          const resolvedSec: CurrencyCode = storedSecondary === "EUR" ? "USD" : storedSecondary;
          setSecondaryCurrencyState(resolvedSec);
          setQuickCurrencies(["EUR", resolvedSec]);
        }
      } catch {}
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (pathname === "/login") {
      loadedServerRef.current = false;
      return;
    }
    if (loadedServerRef.current) return;

    let active = true;
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        loadedServerRef.current = true;
        const primary = isCurrencyCode(data.displayCurrency) ? data.displayCurrency : "EUR";
        const fallbackSec: CurrencyCode = primary === "USD" ? "EUR" : "USD";
        const rawSec = isCurrencyCode(data.secondaryCurrency)
          ? data.secondaryCurrency
          : fallbackSec;
        const sec: CurrencyCode = rawSec === primary ? fallbackSec : rawSec;

        setDisplayCurrencyState(primary);
        setSecondaryCurrencyState(sec);
        setQuickCurrencies([primary, sec]);
        persistCurrencyPrefs(primary, sec);

        if (data.fxRates && typeof data.fxRates === "object") {
          setFxRates({ ...DEFAULT_FX_RATES, ...data.fxRates });
        } else if (typeof data.fx?.rate === "number") {
          setFxRates((prev) => ({ ...prev, DKK: data.fx.rate }));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [pathname]);

  const setDisplayCurrency = useCallback(
    async (next: CurrencyCode) => {
      const prevDisplay = displayCurrency;
      setDisplayCurrencyState(next);

      let nextSecondary = secondaryCurrency;
      if (next === secondaryCurrency && prevDisplay !== next) {
        nextSecondary = prevDisplay;
        setSecondaryCurrencyState(prevDisplay);
      }

      setQuickCurrencies((prevPair) => {
        if (prevPair.includes(next)) return prevPair;
        return [next, nextSecondary];
      });
      persistCurrencyPrefs(next, nextSecondary);

      await Promise.all([
        fetch("/api/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "set_currency", currency: next }),
        }).catch(() => {}),
        nextSecondary !== secondaryCurrency
          ? fetch("/api/settings", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "set_secondary_currency", currency: nextSecondary }),
            }).catch(() => {})
          : Promise.resolve(),
      ]);
    },
    [displayCurrency, secondaryCurrency]
  );

  const setSecondaryCurrency = useCallback(
    async (next: CurrencyCode) => {
      const resolved = next === displayCurrency ? (next === "USD" ? "EUR" : "USD") : next;
      setSecondaryCurrencyState(resolved);
      setQuickCurrencies([displayCurrency, resolved]);
      persistCurrencyPrefs(displayCurrency, resolved);
      await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_secondary_currency", currency: resolved }),
      }).catch(() => {});
    },
    [displayCurrency]
  );

  const refreshFx = useCallback(async () => {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "refresh_fx" }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.fxRates && typeof data.fxRates === "object") {
        setFxRates({ ...DEFAULT_FX_RATES, ...data.fxRates });
      } else if (typeof data.fx?.rate === "number") {
        setFxRates((prev) => ({ ...prev, DKK: data.fx.rate }));
      }
    }
  }, []);

  const toggleHideNumbers = useCallback(() => {
    setHideNumbers((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HIDE_KEY, String(next));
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
      const converted = convertMinorUnits(amountMinor, sourceCurrency, displayCurrency, fxRates);
      return formatMoney(converted, displayCurrency, opts);
    },
    [displayCurrency, fxRates, hideNumbers]
  );

  const formatNative = useCallback(
    (amountMinor: number, currency: CurrencyCode, opts?: { compact?: boolean; showSign?: boolean }) => {
      if (hideNumbers) return "••••••";
      return formatMoney(amountMinor, currency, opts);
    },
    [hideNumbers]
  );

  const eurToDkkRate = fxRates.DKK;

  const value = useMemo(
    () => ({
      displayCurrency,
      secondaryCurrency,
      quickCurrencies,
      setDisplayCurrency,
      setSecondaryCurrency,
      fxRates,
      eurToDkkRate,
      refreshFx,
      hideNumbers,
      toggleHideNumbers,
      formatConverted,
      formatNative,
    }),
    [
      displayCurrency,
      secondaryCurrency,
      quickCurrencies,
      setDisplayCurrency,
      setSecondaryCurrency,
      fxRates,
      eurToDkkRate,
      refreshFx,
      hideNumbers,
      toggleHideNumbers,
      formatConverted,
      formatNative,
    ]
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency() {
  const ctx = useContext(CurrencyContext);
  if (!ctx) throw new Error("useCurrency must be used within CurrencyProvider");
  return ctx;
}
