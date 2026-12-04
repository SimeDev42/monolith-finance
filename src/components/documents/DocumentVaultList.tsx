"use client";

import React, { useMemo, useState } from "react";
import { FileText, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DOC_TYPE_LABELS, statusBadgeProps, type DocRow, type DocStatus } from "./types";

type StatusFilter = "all" | "extracted" | "censored" | "approved";

function matchesStatusFilter(status: DocStatus, filter: StatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "extracted") return status === "extracted";
  if (filter === "censored") return status === "censored_deterministic" || status === "redacted";
  return status === "approved" || status === "analyzed";
}

export function DocumentVaultList({
  docs,
  selectedDocId,
  onSelect,
}: {
  docs: DocRow[];
  selectedDocId: number | null;
  onSelect: (id: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const filteredDocs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs.filter((doc) => {
      if (!matchesStatusFilter(doc.status, statusFilter)) return false;
      if (!q) return true;
      const haystack = [
        doc.englishTitle || "",
        doc.title,
        DOC_TYPE_LABELS[doc.docType] || doc.docType,
        doc.periodMonth || "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [docs, query, statusFilter]);

  return (
    <Card>
      <CardHeader className="pb-3 space-y-2.5">
        <CardTitle className="text-sm flex items-center justify-between">
          <span className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-foreground" />
            Document Vault ({filteredDocs.length}
            {filteredDocs.length !== docs.length ? ` of ${docs.length}` : ""})
          </span>
          <span className="text-[11px] font-normal text-muted-foreground">Click to open stage</span>
        </CardTitle>

        {docs.length > 0 && (
          <div className="space-y-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search vault documents"
                placeholder="Search title, type, or month..."
                className="h-8 pl-8 pr-7 text-xs"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear vault search"
                  className="absolute right-2 top-2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "extracted", label: "Extracted" },
                  { id: "censored", label: "Censored / AI" },
                  { id: "approved", label: "Approved" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={statusFilter === tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                    statusFilter === tab.id
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-muted/40 text-muted-foreground border-border hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-2">
        {docs.length === 0 ? (
          <p className="text-xs text-muted-foreground py-4 text-center">
            No documents yet. Upload a PDF or paste text above to start.
          </p>
        ) : filteredDocs.length === 0 ? (
          <p className="text-xs text-muted-foreground py-4 text-center">
            No documents match your filter.
          </p>
        ) : (
          filteredDocs.map((doc) => {
            const badge = statusBadgeProps(doc.status);
            const isSelected = selectedDocId === doc.id;

            return (
              <button
                type="button"
                key={doc.id}
                onClick={() => onSelect(doc.id)}
                className={`w-full text-left rounded-xl border p-3 cursor-pointer transition-colors ${
                  isSelected
                    ? "border-foreground/50 bg-accent/60"
                    : "border-border hover:bg-muted/40"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div
                      className="text-sm font-medium truncate"
                      title={doc.englishTitle || doc.title}
                    >
                      {doc.englishTitle || doc.title}
                    </div>
                    <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2 mt-0.5">
                      <span>{DOC_TYPE_LABELS[doc.docType] || doc.docType}</span>
                      {doc.periodMonth && <span>· {doc.periodMonth}</span>}
                      {doc.redactionCount > 0 && <span>· {doc.redactionCount} scrubbed</span>}
                    </div>
                  </div>
                  <Badge variant="outline" className={`text-[10px] shrink-0 ${badge.className}`}>
                    {badge.label}
                  </Badge>
                </div>
              </button>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
