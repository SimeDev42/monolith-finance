"use client";

import React from "react";
import { formatMoney, type CurrencyCode } from "@/lib/finance/currency";
import { useCurrency } from "./CurrencyContext";

export function MoneyValue({
  amountMinor,
  currency,
  compact = false,
  showSign = false,
  className = "",
  decimalClassName = "opacity-65 text-[0.72em] font-medium",
}: {
  amountMinor: number;
  currency: CurrencyCode;
  compact?: boolean;
  showSign?: boolean;
  className?: string;
  decimalClassName?: string;
}) {
  const { hideNumbers } = useCurrency();
  const formatted = formatMoney(amountMinor, currency, { compact, showSign });

  if (compact) {
    return (
      <span
        className={`tabular-nums ${hideNumbers ? "privacy-blur" : ""} ${className}`}
        aria-label={hideNumbers ? "Hidden amount" : formatted}
      >
        {formatted}
      </span>
    );
  }

  const match = formatted.match(/^(.*?)([.,]\d{2})(.*)$/);

  return (
    <span
      className={`tabular-nums ${hideNumbers ? "privacy-blur" : ""} ${className}`}
      aria-label={hideNumbers ? "Hidden amount" : formatted}
    >
      {match ? (
        <>
          <span>{match[1]}</span>
          <span className={decimalClassName}>
            {match[2]}
            {match[3]}
          </span>
        </>
      ) : (
        formatted
      )}
    </span>
  );
}
