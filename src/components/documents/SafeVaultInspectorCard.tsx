"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp, Database } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SafeVaultPayload } from "./types";

export function SafeVaultInspectorCard({ safeVault }: { safeVault: SafeVaultPayload | null }) {
  const [open, setOpen] = useState(false);

  return (
    <Card>
      <CardHeader className="py-3.5">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="w-full flex items-center justify-between text-left cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <Database className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <div>
              <CardTitle className="text-sm">Preview Safe Vault Data (Future MCP Payload)</CardTitle>
              <CardDescription className="text-xs">
                Shows the exact anonymized, SHA-256 verified JSON exposed at{" "}
                <code className="font-mono">/api/documents/safe</code> ({safeVault?.count ?? 0}{" "}
                approved document{(safeVault?.count ?? 0) === 1 ? "" : "s"}).
              </CardDescription>
            </div>
          </div>
          {open ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </button>
      </CardHeader>
      {open && (
        <CardContent className="pt-0 border-t border-border">
          <pre className="mt-3 rounded-xl border border-border bg-muted/30 p-4 text-[11px] font-mono whitespace-pre-wrap max-h-[380px] overflow-y-auto text-muted-foreground">
            {JSON.stringify(safeVault ?? { count: 0, documents: [] }, null, 2)}
          </pre>
        </CardContent>
      )}
    </Card>
  );
}
