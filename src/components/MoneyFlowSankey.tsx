"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useCurrency } from "./CurrencyContext";
import { convertMinorUnits, formatMoney, type CurrencyCode } from "@/lib/finance/currency";

export interface MoneyFlowValues {
  workMinor: number;
  suMinor: number;
  otherIncomeMinor?: number;
  totalIncome: number;
  investMinor: number;
  cushionMinor: number;
  spendingMinor: number;
  fixedMinor: number;
  groceriesPlannedMinor: number;
  groceriesActualMinor?: number;
  electricityMinor: number;
  subscriptionsMinor: number;
  extraCategories?: {
    categoryId: number | null;
    name: string;
    color: string;
    amountMinor: number;
  }[];
  guiltFreeMinor: number;
  deficitMinor?: number;
}

interface SankeyNode {
  id: string;
  label: string;
  subLabel?: string;
  amount: number;
  color: string;
  x: number;
  y: number;
  h: number;
  href?: string;
}

interface SankeyLink {
  id: string;
  label: string;
  from: string;
  to: string;
  amount: number;
  colorFrom: string;
  colorTo: string;
  y1: number;
  h1: number;
  y2: number;
  h2: number;
}

export function MoneyFlowSankey({
  flow,
  displayCurrency,
  investPct,
  cushionPct,
  mode = "planned",
  month,
  categoryIds,
}: {
  flow: MoneyFlowValues;
  displayCurrency: CurrencyCode;
  investPct: number;
  cushionPct: number;
  mode?: "planned" | "actual";
  month: string;
  categoryIds?: {
    salary?: number | null;
    su?: number | null;
    rent?: number | null;
    groceries?: number | null;
    subscriptions?: number | null;
  };
}) {
  const router = useRouter();
  const { formatNative, secondaryCurrency, fxRates, hideNumbers } = useCurrency();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    maxX: number;
    title: string;
    amount: number;
    pctIncome: number;
    pctSpending?: number;
  } | null>(null);

  const extraCats = flow.extraCategories || [];
  const rightCount = 5 + extraCats.length;

  const W = 1080;
  const H = Math.max(560, 100 + rightCount * 58);
  const NODE_W = 18;
  const PAD_Y = 36;
  const USABLE_H = H - PAD_Y * 2;

  const totalBase = Math.max(1, flow.totalIncome);
  const scale = (USABLE_H - 120) / totalBase;
  const minH = (amt: number) => (amt <= 0 ? 12 : Math.max(18, amt * scale));

  const X0 = 165;
  const X1 = 400;
  const X2 = 650;
  const X3 = 895;

  const otherMinor = flow.otherIncomeMinor || 0;
  const hWork = minH(flow.workMinor);
  const hSu = minH(flow.suMinor);
  const hOther = otherMinor > 0 ? minH(otherMinor) : 0;
  const col0Gap = 32;
  const col0TotalH =
    hWork + hSu + (otherMinor > 0 ? hOther + col0Gap : 0) + col0Gap;
  const col0StartY = PAD_Y + Math.max(0, (USABLE_H - col0TotalH) / 2);

  const hTotal = Math.max(36, hWork + hSu + hOther);
  const yTotal = PAD_Y + Math.max(0, (USABLE_H - hTotal) / 2);

  const hInv = minH(flow.investMinor);
  const hCush = minH(flow.cushionMinor);
  const hSpend = minH(flow.spendingMinor);
  const col2Gap = 26;
  const col2TotalH = hInv + hCush + hSpend + col2Gap * 2;
  const col2StartY = PAD_Y + Math.max(0, (USABLE_H - col2TotalH) / 2);

  const isDeficit = (flow.deficitMinor || 0) > 0;
  const lastNodeAmount = isDeficit ? flow.deficitMinor! : flow.guiltFreeMinor;

  const spendChildren = [
    {
      id: "fixed",
      label: "Fixed Spendings",
      subLabel: "Rent, utilities",
      amount: flow.fixedMinor,
      color: "#6366f1",
      href: categoryIds?.rent ? `/transactions?month=${month}&categoryId=${categoryIds.rent}` : `/transactions?month=${month}&type=expense`,
    },
    {
      id: "groceries",
      label: "Food & Groceries",
      subLabel:
        mode === "planned" && flow.groceriesActualMinor !== undefined
          ? `${formatNative(flow.groceriesActualMinor, displayCurrency)} spent`
          : undefined,
      amount: flow.groceriesPlannedMinor,
      color: "#f59e0b",
      href: categoryIds?.groceries ? `/transactions?month=${month}&categoryId=${categoryIds.groceries}` : `/transactions?month=${month}&type=expense`,
    },
    {
      id: "electricity",
      label: "Electricity Bill",
      amount: flow.electricityMinor,
      color: "#eab308",
      href: `/transactions?month=${month}&type=expense`,
    },
    {
      id: "subs",
      label: "Subscriptions",
      amount: flow.subscriptionsMinor,
      color: "#ec4899",
      href: categoryIds?.subscriptions ? `/transactions?month=${month}&categoryId=${categoryIds.subscriptions}` : `/transactions?month=${month}&type=expense`,
    },
    ...extraCats.map((ec, idx) => ({
      id: `extra-${ec.categoryId ?? idx}`,
      label: ec.name,
      subLabel: undefined as string | undefined,
      amount: ec.amountMinor,
      color: ec.color || "#64748b",
      href:
        ec.categoryId !== null
          ? `/transactions?month=${month}&categoryId=${ec.categoryId}`
          : `/transactions?month=${month}&categoryId=uncategorized`,
    })),
    {
      id: "guiltfree",
      label: isDeficit ? "Over-Allocated" : "Guilt-Free Account",
      subLabel: isDeficit ? "Exceeds spending budget" : "Remaining",
      amount: lastNodeAmount,
      color: isDeficit ? "#f43f5e" : "#10b981",
      href: `/transactions?month=${month}&type=expense`,
    },
  ];

  const col3Gap = 22;
  const rawHeights = spendChildren.map((c) => minH(c.amount));
  const totalGaps3 = col3Gap * (spendChildren.length - 1);
  const sumRaw3 = rawHeights.reduce((a, b) => a + b, 0) + totalGaps3;
  const fitFactor = sumRaw3 > USABLE_H ? (USABLE_H - totalGaps3) / rawHeights.reduce((a, b) => a + b, 0) : 1;
  const col3Heights = rawHeights.map((h) => Math.max(16, h * fitFactor));
  const col3TotalH = col3Heights.reduce((a, b) => a + b, 0) + totalGaps3;
  let curY3 = PAD_Y + Math.max(0, (USABLE_H - col3TotalH) / 2);

  const actualInvPct = flow.totalIncome > 0 ? Math.round((flow.investMinor / flow.totalIncome) * 100) : 0;
  const actualCushPct = flow.totalIncome > 0 ? Math.round((flow.cushionMinor / flow.totalIncome) * 100) : 0;
  const actualSpendPct = Math.max(0, 100 - actualInvPct - actualCushPct);

  const nodes: SankeyNode[] = [
    {
      id: "work",
      label: "Work Income",
      amount: flow.workMinor,
      color: "#10b981",
      x: X0,
      y: col0StartY,
      h: hWork,
      href: categoryIds?.salary ? `/transactions?month=${month}&categoryId=${categoryIds.salary}` : `/transactions?month=${month}&type=income`,
    },
    {
      id: "su",
      label: "Grants & Benefits",
      amount: flow.suMinor,
      color: "#06b6d4",
      x: X0,
      y: col0StartY + hWork + col0Gap,
      h: hSu,
      href: categoryIds?.su ? `/transactions?month=${month}&categoryId=${categoryIds.su}` : `/transactions?month=${month}&type=income`,
    },
    ...(otherMinor > 0
      ? [
          {
            id: "other_income",
            label: "Other Income",
            amount: otherMinor,
            color: "#2dd4bf",
            x: X0,
            y: col0StartY + hWork + col0Gap + hSu + col0Gap,
            h: hOther,
            href: `/transactions?month=${month}&type=income`,
          } satisfies SankeyNode,
        ]
      : []),
    {
      id: "income",
      label: "Monthly Income",
      amount: flow.totalIncome,
      color: "#34d399",
      x: X1,
      y: yTotal,
      h: hTotal,
      href: `/transactions?month=${month}&type=income`,
    },
    {
      id: "invest",
      label: `Investments (${mode === "planned" ? investPct : actualInvPct}%)`,
      amount: flow.investMinor,
      color: "#22c55e",
      x: X2,
      y: col2StartY,
      h: hInv,
      href: `/wealth`,
    },
    {
      id: "cushion",
      label: `Cushion Fund (${mode === "planned" ? cushionPct : actualCushPct}%)`,
      amount: flow.cushionMinor,
      color: "#06b6d4",
      x: X2,
      y: col2StartY + hInv + col2Gap,
      h: hCush,
      href: `/accounts`,
    },
    {
      id: "spending",
      label: `Spending (${mode === "planned" ? Math.max(0, 100 - investPct - cushionPct) : actualSpendPct}%)`,
      amount: flow.spendingMinor,
      color: "#8b5cf6",
      x: X2,
      y: col2StartY + hInv + col2Gap + hCush + col2Gap,
      h: hSpend,
      href: `/transactions?month=${month}&type=expense`,
    },
  ];

  const col3Nodes: SankeyNode[] = spendChildren.map((c, idx) => {
    const h = col3Heights[idx];
    const node: SankeyNode = {
      id: c.id,
      label: c.label,
      subLabel: c.subLabel,
      amount: c.amount,
      color: c.color,
      x: X3,
      y: curY3,
      h,
      href: c.href,
    };
    curY3 += h + col3Gap;
    return node;
  });
  nodes.push(...col3Nodes);

  const nodeMap = Object.fromEntries(nodes.map((n) => [n.id, n]));

  const links: SankeyLink[] = [
    {
      id: "work-income",
      label: "Work → Monthly Income",
      from: "work",
      to: "income",
      amount: flow.workMinor,
      colorFrom: "#10b981",
      colorTo: "#34d399",
      y1: nodeMap.work.y,
      h1: nodeMap.work.h,
      y2: nodeMap.income.y,
      h2: hWork,
    },
    {
      id: "su-income",
      label: "Grants & Benefits → Monthly Income",
      from: "su",
      to: "income",
      amount: flow.suMinor,
      colorFrom: "#06b6d4",
      colorTo: "#34d399",
      y1: nodeMap.su.y,
      h1: nodeMap.su.h,
      y2: nodeMap.income.y + hWork,
      h2: hSu,
    },
    ...(otherMinor > 0 && nodeMap.other_income
      ? [
          {
            id: "other-income",
            label: "Other Income → Monthly Income",
            from: "other_income",
            to: "income",
            amount: otherMinor,
            colorFrom: "#2dd4bf",
            colorTo: "#34d399",
            y1: nodeMap.other_income.y,
            h1: nodeMap.other_income.h,
            y2: nodeMap.income.y + hWork + hSu,
            h2: hOther,
          } satisfies SankeyLink,
        ]
      : []),
  ];

  const sum2 = Math.max(1, hInv + hCush + hSpend);
  const sliceInv = (hInv / sum2) * hTotal;
  const sliceCush = (hCush / sum2) * hTotal;
  const sliceSpend = (hSpend / sum2) * hTotal;

  links.push(
    {
      id: "inc-invest",
      label: "Income → Investments",
      from: "income",
      to: "invest",
      amount: flow.investMinor,
      colorFrom: "#34d399",
      colorTo: "#22c55e",
      y1: nodeMap.income.y,
      h1: sliceInv,
      y2: nodeMap.invest.y,
      h2: nodeMap.invest.h,
    },
    {
      id: "inc-cushion",
      label: "Income → Cushion Fund",
      from: "income",
      to: "cushion",
      amount: flow.cushionMinor,
      colorFrom: "#34d399",
      colorTo: "#06b6d4",
      y1: nodeMap.income.y + sliceInv,
      h1: sliceCush,
      y2: nodeMap.cushion.y,
      h2: nodeMap.cushion.h,
    },
    {
      id: "inc-spending",
      label: "Income → Spending",
      from: "income",
      to: "spending",
      amount: flow.spendingMinor,
      colorFrom: "#34d399",
      colorTo: "#8b5cf6",
      y1: nodeMap.income.y + sliceInv + sliceCush,
      h1: sliceSpend,
      y2: nodeMap.spending.y,
      h2: nodeMap.spending.h,
    }
  );

  const sum3 = Math.max(1, col3Heights.reduce((a, b) => a + b, 0));
  let spendCursorY = nodeMap.spending.y;
  col3Nodes.forEach((child, idx) => {
    const sliceH = (col3Heights[idx] / sum3) * nodeMap.spending.h;
    links.push({
      id: `spend-${child.id}`,
      label: `Spending → ${child.label}`,
      from: "spending",
      to: child.id,
      amount: child.amount,
      colorFrom: "#8b5cf6",
      colorTo: child.color,
      y1: spendCursorY,
      h1: sliceH,
      y2: child.y,
      h2: child.h,
    });
    spendCursorY += sliceH;
  });

  function ribbonPath(l: SankeyLink): string {
    const x1 = nodeMap[l.from].x + NODE_W;
    const x2 = nodeMap[l.to].x;
    const mx = (x1 + x2) / 2;
    return [
      `M ${x1} ${l.y1}`,
      `C ${mx} ${l.y1}, ${mx} ${l.y2}, ${x2} ${l.y2}`,
      `L ${x2} ${l.y2 + l.h2}`,
      `C ${mx} ${l.y2 + l.h2}, ${mx} ${l.y1 + l.h1}, ${x1} ${l.y1 + l.h1}`,
      "Z",
    ].join(" ");
  }

  function showTip(e: React.MouseEvent, title: string, amount: number, isSpendingChild?: boolean) {
    const rect = e.currentTarget.closest("div")?.getBoundingClientRect();
    if (!rect) return;
    setTooltip({
      x: e.clientX - rect.left + 12,
      y: e.clientY - rect.top - 12,
      maxX: Math.max(8, rect.width - 240),
      title,
      amount,
      pctIncome: flow.totalIncome > 0 ? Math.round((amount / flow.totalIncome) * 100) : 0,
      pctSpending: isSpendingChild && flow.spendingMinor > 0 ? Math.round((amount / flow.spendingMinor) * 100) : undefined,
    });
  }

  const secondaryCurr: CurrencyCode =
    secondaryCurrency !== displayCurrency
      ? secondaryCurrency
      : displayCurrency === "EUR"
      ? "USD"
      : "EUR";

  return (
    <div className="relative w-full overflow-x-auto">
      {tooltip && (
        <div
          className="pointer-events-none absolute z-20 rounded-xl border border-border bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-xl backdrop-blur-sm"
          style={{ left: Math.max(8, Math.min(tooltip.x, tooltip.maxX)), top: Math.max(8, tooltip.y) }}
        >
          <div className="font-semibold text-popover-foreground">{tooltip.title}</div>
          <div className="font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
            {formatNative(tooltip.amount, displayCurrency)}
            {!hideNumbers && (
              <span className="text-muted-foreground ml-1.5">
                (≈ {formatMoney(convertMinorUnits(tooltip.amount, displayCurrency, secondaryCurr, fxRates), secondaryCurr)})
              </span>
            )}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            {tooltip.pctIncome}% of total income
            {tooltip.pctSpending !== undefined ? ` · ${tooltip.pctSpending}% of spending` : ""}
          </div>
        </div>
      )}

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[820px] h-auto select-none">
        <defs>
          {links.map((l) => (
            <linearGradient key={`grad-${l.id}`} id={`grad-${l.id}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={l.colorFrom} stopOpacity={0.55} />
              <stop offset="100%" stopColor={l.colorTo} stopOpacity={0.55} />
            </linearGradient>
          ))}
        </defs>

        {links.map((l) => {
          const active = hoveredId === l.id || hoveredId === l.from || hoveredId === l.to;
          return (
            <path
              key={l.id}
              d={ribbonPath(l)}
              fill={`url(#grad-${l.id})`}
              opacity={hoveredId && !active ? 0.18 : 0.88}
              className="transition-opacity duration-150 cursor-pointer"
              onMouseMove={(e) => {
                setHoveredId(l.id);
                showTip(e, l.label, l.amount, l.from === "spending");
              }}
              onMouseLeave={() => {
                setHoveredId(null);
                setTooltip(null);
              }}
            />
          );
        })}

        {nodes.map((n) => {
          const isLeft = n.x === X0;
          const isRight = n.x === X3;
          const labelX = isLeft ? n.x - 10 : n.x + NODE_W + 10;
          const anchor = isLeft ? "end" : "start";
          const pct = flow.totalIncome > 0 ? Math.round((n.amount / flow.totalIncome) * 100) : 0;

          return (
            <g
              key={n.id}
              tabIndex={n.href ? 0 : undefined}
              role={n.href ? "link" : undefined}
              aria-label={
                n.href
                  ? `${n.label}: ${formatNative(n.amount, displayCurrency)}${n.id !== "income" ? ` (${pct}%)` : ""}`
                  : undefined
              }
              onMouseMove={(e) => {
                setHoveredId(n.id);
                showTip(e, n.label, n.amount, isRight);
              }}
              onMouseLeave={() => {
                setHoveredId(null);
                setTooltip(null);
              }}
              onClick={() => n.href && router.push(n.href)}
              onKeyDown={(e) => {
                if (n.href && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  router.push(n.href);
                }
              }}
              className={
                n.href
                  ? "cursor-pointer focus:outline-none focus-visible:opacity-90"
                  : "cursor-default"
              }
            >
              <rect x={n.x} y={n.y} width={NODE_W} height={n.h} rx={5} fill={n.color} />
              <text
                x={labelX}
                y={n.y + n.h / 2 - (n.subLabel ? 9 : 4)}
                textAnchor={anchor}
                className="fill-foreground text-[12px] font-semibold"
              >
                {n.label}
              </text>
              <text
                x={labelX}
                y={n.y + n.h / 2 + (n.subLabel ? 5 : 11)}
                textAnchor={anchor}
                className="fill-muted-foreground text-[11px] font-mono tabular-nums"
              >
                {formatNative(n.amount, displayCurrency)}
                {n.id !== "income" ? ` (${pct}%)` : ""}
              </text>
              {n.subLabel && (
                <text
                  x={labelX}
                  y={n.y + n.h / 2 + 18}
                  textAnchor={anchor}
                  className="fill-muted-foreground/75 text-[10px]"
                >
                  {n.subLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
