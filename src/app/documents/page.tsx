"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  FileText,
  FileUp,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DocumentVaultList } from "@/components/documents/DocumentVaultList";
import { SafeVaultInspectorCard } from "@/components/documents/SafeVaultInspectorCard";
import {
  DOC_TYPE_LABELS,
  type DocDetail,
  type DocRow,
  type DocType,
  type RedactionLogItem,
  type SafeVaultPayload,
  type StructuredDocumentData,
  type StructuredExtraFact,
  type StructuredKeyFigure,
  type StructuredLineItem,
} from "@/components/documents/types";
import { MarkdownViewer } from "@/components/MarkdownViewer";
import { PlateMarkdownEditor } from "@/components/PlateMarkdownEditor";
import {
  DOC_TYPE_KEYS,
  getTemplateFieldLabel,
  getTemplateFieldsForDocType,
  renderStructuredMarkdown,
  slugifyFieldKey,
  type CustomTemplatesMap,
} from "@/lib/documents/templates";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function getActiveStepNumber(doc: DocDetail | null): 1 | 2 | 3 | 4 {
  if (!doc) return 1;
  if (doc.status === "approved" || doc.status === "analyzed") return 4;
  if (doc.status === "redacted") return 3;
  if (doc.status === "censored_deterministic") return 2;
  return 1;
}

function getActiveStageText(doc: DocDetail): string {
  if (doc.status === "approved" || doc.status === "analyzed") {
    return doc.approvedMarkdown || doc.redactedMarkdown || doc.deterministicText || doc.extractedText;
  }
  if (doc.status === "redacted") {
    return doc.redactedMarkdown || doc.deterministicText || doc.extractedText;
  }
  if (doc.status === "censored_deterministic") {
    return doc.deterministicText || doc.extractedText;
  }
  return doc.extractedText;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function DocumentsPage() {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<DocDetail | null>(null);
  const [editableText, setEditableText] = useState("");
  const [editableStructuredJson, setEditableStructuredJson] = useState("{}");
  const [editorRevision, setEditorRevision] = useState(0);

  const [safeVault, setSafeVault] = useState<SafeVaultPayload | null>(null);
  const [customTemplates, setCustomTemplates] = useState<CustomTemplatesMap>({});
  const [showRawStructuredJson, setShowRawStructuredJson] = useState(false);
  const [activeTab, setActiveTab] = useState<"structured" | "plate" | "preview" | "raw" | "compare">("plate");
  const [step3DocType, setStep3DocType] = useState<DocType>("paycheck");
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldValue, setNewFieldValue] = useState("");

  // Upload / Paste state
  const [uploadMode, setUploadMode] = useState<"file" | "paste">("file");
  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [titleInput, setTitleInput] = useState("");
  const [docTypeInput, setDocTypeInput] = useState<DocType>("paycheck");
  const [periodMonthInput, setPeriodMonthInput] = useState(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [pastedText, setPastedText] = useState("");

  // Working states & messages
  const [uploading, setUploading] = useState(false);
  const [censoring, setCensoring] = useState(false);
  const [aiParsing, setAiParsing] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);
  const [blocklistTerm, setBlocklistTerm] = useState("");
  const [banner, setBanner] = useState<{ type: "info" | "error"; text: string } | null>(null);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<{ id: number; title: string } | null>(
    null
  );

  const loadVaultAndSafeData = useCallback(async () => {
    const [docsRes, safeRes, settingsRes] = await Promise.all([
      fetch("/api/documents"),
      fetch("/api/documents/safe"),
      fetch("/api/documents/settings"),
    ]);

    if (docsRes.ok) {
      const data = await docsRes.json();
      const list: DocRow[] = data.documents || [];
      setDocs(list);
      setSelectedDocId((prev) => {
        if (prev && list.some((d) => d.id === prev)) return prev;
        return null;
      });
    }

    if (safeRes.ok) {
      setSafeVault(await safeRes.json());
    }

    if (settingsRes.ok) {
      const sData = await settingsRes.json();
      setCustomTemplates(sData.customTemplates || {});
    }
  }, []);

  const loadSelectedDoc = useCallback(async (id: number | null) => {
    if (!id) {
      setSelectedDoc(null);
      setEditableText("");
      setEditableStructuredJson("{}");
      return;
    }
    const res = await fetch(`/api/documents/${id}`);
    if (res.ok) {
      const data = await res.json();
      const doc: DocDetail = data.document;
      setSelectedDoc(doc);
      setStep3DocType(doc.docType);
      setEditableText(getActiveStageText(doc));
      setEditableStructuredJson(doc.approvedStructuredData || doc.structuredData || "{}");
      setActiveTab(
        doc.status === "redacted" || doc.status === "approved" || doc.status === "analyzed"
          ? "structured"
          : "plate"
      );
      setShowRawStructuredJson(false);
      setEditorRevision((r) => r + 1);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadVaultAndSafeData();
    });
    return () => {
      active = false;
    };
  }, [loadVaultAndSafeData]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadSelectedDoc(selectedDocId);
    });
    return () => {
      active = false;
    };
  }, [selectedDocId, loadSelectedDoc]);

  async function handleUploadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (uploading) return;
    setBanner(null);

    if (uploadMode === "file" && !file) {
      setBanner({ type: "error", text: "Select a PDF or text file first." });
      return;
    }
    if (uploadMode === "paste" && pastedText.trim().length < 10) {
      setBanner({ type: "error", text: "Paste at least 10 characters of document text." });
      return;
    }

    setUploading(true);
    try {
      let res: Response;
      if (uploadMode === "file" && file) {
        const fd = new FormData();
        fd.append("file", file);
        if (titleInput.trim()) fd.append("title", titleInput.trim());
        fd.append("docType", docTypeInput);
        if (periodMonthInput.trim()) fd.append("periodMonth", periodMonthInput.trim());
        fd.append("autoRedact", "false");
        res = await fetch("/api/documents", { method: "POST", body: fd });
      } else {
        res = await fetch("/api/documents", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title:
              titleInput.trim() || `${DOC_TYPE_LABELS[docTypeInput]} (${periodMonthInput || "Undated"})`,
            docType: docTypeInput,
            periodMonth: periodMonthInput.trim() || null,
            text: pastedText,
            autoRedact: false,
          }),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Upload failed." });
        return;
      }

      setFile(null);
      setTitleInput("");
      setPastedText("");
      await loadVaultAndSafeData();
      setSelectedDocId(data.document.id);
      setBanner({
        type: "info",
        text: `Step 1 complete (${data.extractionEngine || "local"}): Raw PDF discarded. Review the extracted text, then approve to run rule-based censoring.`,
      });
    } catch {
      setBanner({ type: "error", text: "Network error while uploading document." });
    } finally {
      setUploading(false);
    }
  }

  // Stage 1 -> Stage 2: Approve Extraction & Run Deterministic Rule Censor
  async function handleApproveExtractionAndCensor() {
    if (!selectedDoc || censoring) return;
    setCensoring(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/documents/${selectedDoc.id}/censor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extractedText: editableText }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Rule censoring failed." });
        return;
      }
      setSelectedDoc(data.document);
      setStep3DocType(data.document.docType);
      setEditableText(data.document.deterministicText || "");
      setEditableStructuredJson("{}");
      setActiveTab("plate");
      setEditorRevision((r) => r + 1);
      await loadVaultAndSafeData();
      setBanner({
        type: "info",
        text: "Step 2 complete: Blocklist & regex PII scrubbed to [REDACTED]. Choose a template below if needed and inspect the censored text before sending to local Ollama AI.",
      });
    } finally {
      setCensoring(false);
    }
  }

  // Stage 2 -> Stage 3: Approve Censoring & Run Local Ollama Translation + Structured JSON
  async function handleApproveCensorAndRunAi() {
    if (!selectedDoc || aiParsing) return;
    setAiParsing(true);
    setBanner(null);
    try {
      const payload: Record<string, unknown> = {
        docType: step3DocType,
      };
      if (selectedDoc.status === "censored_deterministic") {
        payload.deterministicText = editableText;
      }
      const res = await fetch(`/api/documents/${selectedDoc.id}/redact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Local AI parsing failed." });
        return;
      }
      setSelectedDoc(data.document);
      setStep3DocType(data.document.docType);
      setEditableText(data.document.redactedMarkdown || "");
      setEditableStructuredJson(data.document.structuredData || "{}");
      setActiveTab("structured");
      setShowRawStructuredJson(false);
      setEditorRevision((r) => r + 1);
      await loadVaultAndSafeData();
      setBanner({
        type: "info",
        text:
          data.warning ||
          `Step 3 complete (${data.model}): Structured Template extracted & translated to English. Review or edit fields below before approving for the Safe Vault.`,
      });
    } finally {
      setAiParsing(false);
    }
  }

  async function handleSaveEdits() {
    if (!selectedDoc || savingDoc) return;
    setSavingDoc(true);
    setBanner(null);
    try {
      let body: Record<string, unknown>;
      if (selectedDoc.status === "extracted") {
        body = { action: "update_extracted", extractedText: editableText };
      } else if (selectedDoc.status === "censored_deterministic") {
        body = { action: "update_deterministic", deterministicText: editableText };
      } else {
        body = {
          action: "update_redacted",
          redactedMarkdown: editableText,
          structuredData: editableStructuredJson,
        };
      }

      const res = await fetch(`/api/documents/${selectedDoc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Failed to save edits." });
        return;
      }
      setSelectedDoc(data.document);
      await loadVaultAndSafeData();
      setBanner({ type: "info", text: "Stage edits saved locally." });
    } finally {
      setSavingDoc(false);
    }
  }

  // Stage 3 -> Stage 4: Approve for Safe Vault & Close Document
  async function handleApproveVault() {
    if (!selectedDoc || savingDoc) return;
    setSavingDoc(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/documents/${selectedDoc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          approvedMarkdown: editableText,
          approvedStructuredData: editableStructuredJson,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Failed to approve document." });
        return;
      }
      setSelectedDocId(null);
      setSelectedDoc(null);
      setEditableText("");
      setEditableStructuredJson("{}");
      await loadVaultAndSafeData();
      setBanner({
        type: "info",
        text: `Step 4 complete: "${data.document.title}" approved & SHA-256 locked in the Safe Document Vault.`,
      });
    } finally {
      setSavingDoc(false);
    }
  }

  async function handleRevokeApproval() {
    if (!selectedDoc || savingDoc) return;
    setSavingDoc(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/documents/${selectedDoc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Failed to revoke approval." });
        return;
      }
      setSelectedDoc(data.document);
      await loadVaultAndSafeData();
      setBanner({
        type: "info",
        text: "Vault approval revoked. Document returned to Step 3 review.",
      });
    } finally {
      setSavingDoc(false);
    }
  }

  async function scrubAndBlocklistTerm(term: string) {
    if (!selectedDoc || term.trim().length < 2) return;
    setSavingDoc(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/documents/${selectedDoc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "blocklist_and_rescrub",
          term: term.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Failed to scrub term." });
        return;
      }
      const updatedDoc: DocDetail = data.document;
      setSelectedDoc(updatedDoc);
      setEditableText(getActiveStageText(updatedDoc));
      setEditableStructuredJson(updatedDoc.structuredData || "{}");
      setEditorRevision((r) => r + 1);
      setBlocklistTerm("");
      await loadVaultAndSafeData();
      setBanner({
        type: "info",
        text: "Added to your Personal PII Blocklist and scrubbed to [REDACTED].",
      });
    } finally {
      setSavingDoc(false);
    }
  }

  async function handleBlocklistTerm(e: React.FormEvent) {
    e.preventDefault();
    await scrubAndBlocklistTerm(blocklistTerm);
  }

  async function handleDeleteDoc(id: number) {
    const res = await fetch(`/api/documents/${id}`, { method: "DELETE" });
    if (res.ok) {
      if (selectedDocId === id) {
        setSelectedDocId(null);
      }
      await loadVaultAndSafeData();
      setBanner({ type: "info", text: "Document deleted." });
    }
  }

  const redactionLogs = useMemo(() => {
    if (!selectedDoc) return [];
    return safeJsonParse<RedactionLogItem[]>(selectedDoc.redactionLog, []);
  }, [selectedDoc]);

  const parsedStructured = useMemo(
    () => safeJsonParse<StructuredDocumentData>(editableStructuredJson, {}),
    [editableStructuredJson]
  );

  function parseTemplateInputValue(
    raw: string,
    finalize = false
  ): string | number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (finalize) {
      if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
        const num = Number(trimmed);
        if (Number.isFinite(num)) return num;
      }
      return raw;
    }
    if (/^-?\d+$/.test(trimmed) || /^-?\d+\.\d*[1-9]$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num)) return num;
    }
    return raw;
  }

  function applyStructuredUpdate(
    updater: (prev: {
      englishTitle: string;
      docType: string;
      period: string | null;
      currency: string | null;
      summary: string;
      templateFields: Record<string, string | number | boolean | null>;
      extraFacts: StructuredExtraFact[];
      keyFigures?: StructuredKeyFigure[];
      lineItems?: StructuredLineItem[];
      notes?: string[];
    }) => {
      englishTitle: string;
      docType: string;
      period: string | null;
      currency: string | null;
      summary: string;
      templateFields: Record<string, string | number | boolean | null>;
      extraFacts: StructuredExtraFact[];
      keyFigures?: StructuredKeyFigure[];
      lineItems?: StructuredLineItem[];
      notes?: string[];
    }
  ) {
    const base = {
      englishTitle: parsedStructured.englishTitle || selectedDoc?.title || "Financial Document",
      docType: parsedStructured.docType || selectedDoc?.docType || "other",
      period: parsedStructured.period ?? selectedDoc?.periodMonth ?? null,
      currency: parsedStructured.currency ?? null,
      summary: parsedStructured.summary || "",
      templateFields: { ...(parsedStructured.templateFields || {}) },
      extraFacts: [...(parsedStructured.extraFacts || [])],
      ...(parsedStructured.keyFigures?.length
        ? { keyFigures: parsedStructured.keyFigures }
        : {}),
      ...(parsedStructured.lineItems?.length
        ? { lineItems: parsedStructured.lineItems }
        : {}),
      ...(parsedStructured.notes?.length ? { notes: parsedStructured.notes } : {}),
    };
    const next = updater(base);
    setEditableStructuredJson(JSON.stringify(next, null, 2));
    setEditableText(renderStructuredMarkdown(next, customTemplates));
    setEditorRevision((r) => r + 1);
  }

  const hasUnsavedEdits = useMemo(() => {
    if (!selectedDoc) return false;
    const baseText = getActiveStageText(selectedDoc);
    const baseJson = selectedDoc.approvedStructuredData || selectedDoc.structuredData || "{}";
    return editableText !== baseText || editableStructuredJson !== baseJson;
  }, [selectedDoc, editableText, editableStructuredJson]);

  const activeStep = getActiveStepNumber(selectedDoc);
  const isDocApproved = Boolean(
    selectedDoc &&
      (selectedDoc.status === "approved" || selectedDoc.status === "analyzed") &&
      !hasUnsavedEdits
  );

  const stageMeta = useMemo(() => {
    if (!selectedDoc) return null;
    if (selectedDoc.status === "extracted") {
      return {
        badge: "Step 1 of 4 · Extraction Review",
        title: "Verify raw extracted Markdown before censoring",
        desc: "Your document was extracted locally and the original file was discarded. Check that tables and numbers look clean, edit if needed, then approve to run deterministic rule censoring.",
        tone: "border-border bg-muted/30",
      };
    }
    if (selectedDoc.status === "censored_deterministic") {
      return {
        badge: "Step 2 of 4 · Deterministic Censor Review",
        title: "Verify Personal Blocklist & regex censoring before local AI",
        desc: "Your Personal Blocklist, CPR, Codice Fiscale, IBAN, bank accounts, emails, phones, and CVRs have been replaced with [REDACTED]. Add any missed terms below or highlight text in the Plate Editor and click Redact Selection before running Ollama.",
        tone: "border-amber-500/35 bg-amber-500/10",
      };
    }
    if (selectedDoc.status === "redacted") {
      return {
        badge: "Step 3 of 4 · Local AI Parse Review",
        title: "Verify English translation, structured JSON & final [REDACTED] scrub",
        desc: "Local Ollama translated the document to English, extracted key figures & line items, and censored contextual PII. Check all tabs below, make any edits in Plate, and approve to lock into the Safe Vault.",
        tone: "border-cyan-500/35 bg-cyan-500/10",
      };
    }
    return {
      badge: "Step 4 of 4 · Safe Vault Approved",
      title: "Locked with SHA-256 & ready for future MCP agents",
      desc: "This document is approved and exposed in the anonymized Safe Vault dataset. Revoke approval if you need to re-edit or re-parse it.",
      tone: "border-emerald-500/35 bg-emerald-500/10",
    };
  }, [selectedDoc]);

  return (
    <AppShell
      title="Safe Document Vault"
      subtitle="Step-by-step local pipeline: Extract → Rule Censor → Local AI Parse → Vault Approval"
    >
      <div className="space-y-6">
        {/* 4-Step Guided Pipeline Stepper */}
        <div className="rounded-xl border border-border bg-card px-4 py-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {[
                { step: 1, title: "1. Extract", desc: "Local PDF / OCR" },
                { step: 2, title: "2. Rule Censor", desc: "Blocklist & Regex" },
                { step: 3, title: "3. Local AI Parse", desc: "Template + English" },
                { step: 4, title: "4. Vault Approved", desc: "SHA-256 Locked" },
              ].map((item, idx) => {
                const isDone =
                  selectedDoc !== null &&
                  (activeStep > item.step ||
                    (item.step === 4 &&
                      (selectedDoc.status === "approved" || selectedDoc.status === "analyzed")));
                const isCurrent = selectedDoc !== null && activeStep === item.step && !isDone;

                return (
                  <React.Fragment key={item.step}>
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-6 w-6 rounded-full text-xs font-semibold flex items-center justify-center border transition-colors ${
                          isDone
                            ? "bg-primary text-primary-foreground border-primary"
                            : isCurrent
                            ? "bg-primary text-primary-foreground border-primary ring-2 ring-ring/30"
                            : "bg-muted text-muted-foreground border-border"
                        }`}
                      >
                        {isDone ? <Check className="h-3.5 w-3.5" /> : item.step}
                      </span>
                      <div>
                        <div
                          className={`text-xs font-semibold leading-tight ${
                            isCurrent ? "text-foreground" : isDone ? "text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {item.title}
                        </div>
                        <div className="text-[10px] text-muted-foreground leading-tight">
                          {item.desc}
                        </div>
                      </div>
                    </div>
                    {idx < 3 && (
                      <div className="hidden md:block h-px w-5 bg-border" aria-hidden="true" />
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            <Badge
              variant="outline"
              className="gap-1.5 text-[11px] font-normal bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 py-1 px-2.5"
            >
              <Lock className="h-3 w-3" />
              Zero cloud calls · {safeVault?.count ?? 0} MCP-safe doc
              {(safeVault?.count ?? 0) === 1 ? "" : "s"}
            </Badge>
          </div>
        </div>

        {banner && (
          <Alert
            variant={banner.type === "error" ? "destructive" : "default"}
            className={
              banner.type === "info"
                ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200"
                : undefined
            }
          >
            <AlertDescription className="text-xs">{banner.text}</AlertDescription>
          </Alert>
        )}

        {/* Main Grid: Upload & Vault + Plate Document Canvas */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Left Column: Upload & Document List */}
          <div className="xl:col-span-4 space-y-6">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FileUp className="h-4 w-4 text-foreground" />
                  Add Document (Starts at Step 1)
                </CardTitle>
                <CardDescription className="text-xs">
                  Extracts locally and pauses for your review before any censoring runs.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleUploadSubmit} className="space-y-3">
                  <div className="inline-flex rounded-lg bg-muted p-0.5 border border-border">
                    <button
                      type="button"
                      onClick={() => setUploadMode("file")}
                      className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        uploadMode === "file"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground"
                      }`}
                    >
                      PDF / Text File
                    </button>
                    <button
                      type="button"
                      onClick={() => setUploadMode("paste")}
                      className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        uploadMode === "paste"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground"
                      }`}
                    >
                      Paste Text
                    </button>
                  </div>

                  {uploadMode === "file" ? (
                    <label
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragActive(true);
                      }}
                      onDragLeave={() => setDragActive(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragActive(false);
                        const dropped = e.dataTransfer.files?.[0];
                        if (dropped) {
                          setFile(dropped);
                          if (!titleInput) {
                            setTitleInput(dropped.name.replace(/\.[^.]+$/, ""));
                          }
                        }
                      }}
                      className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
                        dragActive
                          ? "border-primary bg-accent/50"
                          : "border-border hover:border-foreground/40 hover:bg-muted/30"
                      }`}
                    >
                      <Upload className="h-6 w-6 text-muted-foreground mb-2" />
                      <span className="text-xs font-medium text-foreground">
                        {file ? file.name : "Drop PDF, image, or .txt here, or click to browse"}
                      </span>
                      <span className="text-[11px] text-muted-foreground mt-1">
                        PDF, PNG/JPG/WEBP, TXT · Max 15 MB · Original file is never saved
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,application/pdf,image/*,text/plain"
                        className="hidden"
                        onChange={(e) => {
                          const picked = e.target.files?.[0] || null;
                          setFile(picked);
                          if (picked && !titleInput) {
                            setTitleInput(picked.name.replace(/\.[^.]+$/, ""));
                          }
                        }}
                      />
                    </label>
                  ) : (
                    <textarea
                      value={pastedText}
                      onChange={(e) => setPastedText(e.target.value)}
                      rows={5}
                      placeholder="Paste raw text from a payslip, rent contract, grant letter, invoice, or receipt..."
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <Label className="text-xs">Document Type</Label>
                      <NativeSelect
                        value={docTypeInput}
                        onChange={(e) => setDocTypeInput(e.target.value as DocType)}
                        className="text-xs px-2.5"
                      >
                        {Object.entries(DOC_TYPE_LABELS).map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Period (YYYY-MM)</Label>
                      <Input
                        type="month"
                        value={periodMonthInput}
                        onChange={(e) => setPeriodMonthInput(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs">Title (optional)</Label>
                    <Input
                      value={titleInput}
                      onChange={(e) => setTitleInput(e.target.value)}
                      placeholder="e.g. November Payslip"
                      className="h-9 text-xs"
                    />
                  </div>

                  <Button
                    type="submit"
                    disabled={uploading}
                    className="w-full bg-primary text-primary-foreground hover:bg-primary/90 font-medium gap-2"
                  >
                    {uploading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Extracting Locally...
                      </>
                    ) : (
                      <>
                        <FileText className="h-4 w-4" />
                        Extract Locally (Step 1)
                      </>
                    )}
                  </Button>
                </form>
              </CardContent>
            </Card>

            {/* Vault List with Search & Status Filter */}
            <DocumentVaultList
              docs={docs}
              selectedDocId={selectedDocId}
              onSelect={setSelectedDocId}
            />
          </div>

          {/* Right Column: Stage-Aware Plate Document Canvas */}
          <div className="xl:col-span-8">
            <Card className="h-full flex flex-col">
              <CardHeader className="pb-3 border-b border-border">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Eye className="h-4 w-4 text-muted-foreground" />
                      {selectedDoc
                        ? parsedStructured.englishTitle || selectedDoc.title
                        : "Guided Document Review"}
                    </CardTitle>
                    <CardDescription className="text-xs mt-0.5">
                      {selectedDoc
                        ? `${DOC_TYPE_LABELS[selectedDoc.docType] || selectedDoc.docType}${
                            selectedDoc.periodMonth ? ` · ${selectedDoc.periodMonth}` : ""
                          }`
                        : "Select a document from the Vault or upload a new file to walk through all 4 approval steps."}
                    </CardDescription>
                  </div>
                  {selectedDoc && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedDoc.status !== "extracted" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleApproveExtractionAndCensor}
                          disabled={censoring || aiParsing}
                          className="h-8 text-xs gap-1.5"
                          title="Reset back to Step 2 and re-run deterministic rule censoring from extracted text"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${censoring ? "animate-spin" : ""}`} />
                          Re-run Rule Censor
                        </Button>
                      )}
                      {(selectedDoc.status === "redacted" ||
                        selectedDoc.status === "approved" ||
                        selectedDoc.status === "analyzed") && (
                        <>
                          <NativeSelect
                            aria-label="Template document type"
                            value={step3DocType}
                            onChange={(e) => setStep3DocType(e.target.value as DocType)}
                            disabled={aiParsing || censoring}
                            className="h-8 w-auto px-2 text-xs"
                          >
                            {DOC_TYPE_KEYS.map((key) => (
                              <option key={key} value={key}>
                                {DOC_TYPE_LABELS[key] || key}
                              </option>
                            ))}
                          </NativeSelect>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={handleApproveCensorAndRunAi}
                            disabled={aiParsing || censoring}
                            className="h-8 text-xs gap-1.5"
                          >
                            <Sparkles className={`h-3.5 w-3.5 ${aiParsing ? "animate-spin" : ""}`} />
                            {aiParsing ? "Parsing..." : "Re-run Local AI"}
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setConfirmDeleteDoc({
                            id: selectedDoc.id,
                            title: parsedStructured.englishTitle || selectedDoc.title,
                          })
                        }
                        aria-label={`Delete document ${parsedStructured.englishTitle || selectedDoc.title}`}
                        className="h-8 text-xs text-rose-500 dark:text-rose-400 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              </CardHeader>

              <CardContent className="flex-1 pt-4 space-y-4">
                {!selectedDoc ? (
                  <div className="py-16 text-center space-y-2">
                    <p className="text-sm font-medium text-foreground">No document open</p>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto">
                      Upload a PDF on the left or click any document in your Document Vault to inspect and approve each stage:
                      Extraction → Rule Censoring → Local AI Parsing → Safe Vault.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Current Stage Guidance Banner */}
                    {stageMeta && (
                      <div className={`rounded-xl border p-3.5 space-y-1 ${stageMeta.tone}`}>
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          {stageMeta.badge}
                        </div>
                        <div className="text-sm font-semibold text-foreground">{stageMeta.title}</div>
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          {stageMeta.desc}
                        </p>
                      </div>
                    )}

                    {/* Scrubbed Items & Personal Blocklist Bar (Stages 2, 3, 4) */}
                    {selectedDoc.status !== "extracted" && (
                      <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-medium text-muted-foreground mr-1">
                            Scrubbed to [REDACTED]:
                          </span>
                          {redactionLogs.length === 0 ? (
                            <span className="text-[11px] text-muted-foreground italic">
                              No automatic rule hits — check carefully or add personal terms below.
                            </span>
                          ) : (
                            redactionLogs.map((item, idx) => (
                              <Badge
                                key={`${item.type}-${idx}`}
                                variant="outline"
                                className="text-[10px] font-mono bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                              >
                                {item.type.replace(/_/g, " ")} ×{item.count}
                              </Badge>
                            ))
                          )}
                        </div>

                        <form onSubmit={handleBlocklistTerm} className="flex gap-2">
                          <Input
                            value={blocklistTerm}
                            onChange={(e) => setBlocklistTerm(e.target.value)}
                            placeholder="Missed a name, employer, or address? Add to Personal Blocklist & scrub..."
                            className="h-8 text-xs"
                          />
                          <Button
                            type="submit"
                            size="sm"
                            variant="secondary"
                            disabled={savingDoc || blocklistTerm.trim().length < 2}
                            className="h-8 text-xs shrink-0"
                          >
                            Add to Blocklist & Scrub
                          </Button>
                        </form>
                      </div>
                    )}

                    {/* Stage-Aware Editor / Preview / Diff Tabs */}
                    <Tabs
                      value={activeTab}
                      onValueChange={(v) =>
                        setActiveTab(v as "structured" | "plate" | "preview" | "raw" | "compare")
                      }
                      className="w-full"
                    >
                      <TabsList className="flex-wrap h-auto">
                        {(selectedDoc.status === "redacted" ||
                          selectedDoc.status === "approved" ||
                          selectedDoc.status === "analyzed") && (
                          <TabsTrigger value="structured" className="text-xs">
                            Structured Template {hasUnsavedEdits ? "*" : ""}
                          </TabsTrigger>
                        )}
                        <TabsTrigger value="plate" className="text-xs">
                          Plate Editor {hasUnsavedEdits ? "*" : ""}
                        </TabsTrigger>
                        <TabsTrigger value="preview" className="text-xs">
                          Clean Preview
                        </TabsTrigger>
                        <TabsTrigger value="raw" className="text-xs">
                          Raw Text / Markdown
                        </TabsTrigger>
                        {selectedDoc.status !== "extracted" && (
                          <TabsTrigger value="compare" className="text-xs">
                            {selectedDoc.status === "censored_deterministic"
                              ? "Extracted vs. Rule Censored"
                              : "Rule Censored vs. AI Parsed"}
                          </TabsTrigger>
                        )}
                      </TabsList>

                      <TabsContent value="plate" className="mt-3">
                        <PlateMarkdownEditor
                          docKey={`${selectedDoc.id}-${selectedDoc.status}-${editorRevision}`}
                          initialMarkdown={editableText}
                          onMarkdownChange={setEditableText}
                          onRedactAndBlocklist={
                            selectedDoc.status !== "extracted"
                              ? (term) => {
                                  void scrubAndBlocklistTerm(term);
                                }
                              : undefined
                          }
                        />
                      </TabsContent>

                      <TabsContent value="preview" className="mt-3">
                        <div className="rounded-xl border border-border bg-background/60 p-5 max-h-[480px] overflow-y-auto">
                          <MarkdownViewer content={editableText} />
                        </div>
                      </TabsContent>

                      {(selectedDoc.status === "redacted" ||
                        selectedDoc.status === "approved" ||
                        selectedDoc.status === "analyzed") && (
                        <TabsContent value="structured" className="mt-3 space-y-3">
                          <div className="rounded-xl border border-border bg-background/60 p-4 space-y-4 max-h-[540px] overflow-y-auto">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="text-sm font-semibold">
                                  {parsedStructured.englishTitle || selectedDoc.title}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                  {DOC_TYPE_LABELS[
                                    (parsedStructured.docType || selectedDoc.docType) as DocType
                                  ] ||
                                    parsedStructured.docType ||
                                    selectedDoc.docType}
                                  {parsedStructured.period ? ` · ${parsedStructured.period}` : ""}
                                  {parsedStructured.currency ? ` · ${parsedStructured.currency}` : ""}
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setShowRawStructuredJson((v) => !v)}
                                className="h-7 text-[11px]"
                              >
                                {showRawStructuredJson ? "Form View" : "Edit Raw JSON"}
                              </Button>
                            </div>

                            {showRawStructuredJson ? (
                              <textarea
                                value={editableStructuredJson}
                                onChange={(e) => {
                                  const nextRaw = e.target.value;
                                  setEditableStructuredJson(nextRaw);
                                  const parsed = safeJsonParse<StructuredDocumentData | null>(nextRaw, null);
                                  if (parsed && typeof parsed === "object" && parsed.englishTitle) {
                                    setEditableText(
                                      renderStructuredMarkdown(
                                        {
                                          englishTitle: parsed.englishTitle || selectedDoc.title,
                                          docType: parsed.docType || selectedDoc.docType,
                                          period: parsed.period ?? null,
                                          currency: parsed.currency ?? null,
                                          summary: parsed.summary || "",
                                          templateFields: parsed.templateFields || {},
                                          extraFacts: parsed.extraFacts || [],
                                          ...(parsed.keyFigures ? { keyFigures: parsed.keyFigures } : {}),
                                          ...(parsed.lineItems ? { lineItems: parsed.lineItems } : {}),
                                          ...(parsed.notes ? { notes: parsed.notes } : {}),
                                        },
                                        customTemplates
                                      )
                                    );
                                    setEditorRevision((r) => r + 1);
                                  }
                                }}
                                rows={14}
                                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              />
                            ) : (
                              <>
                                {/* Editable Metadata Grid */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                  <div className="sm:col-span-2 space-y-1">
                                    <Label className="text-[11px] text-muted-foreground">
                                      English Title
                                    </Label>
                                    <Input
                                      value={parsedStructured.englishTitle ?? selectedDoc.title}
                                      onChange={(e) =>
                                        applyStructuredUpdate((prev) => ({
                                          ...prev,
                                          englishTitle: e.target.value,
                                        }))
                                      }
                                      className="h-8 text-xs"
                                    />
                                  </div>
                                  <div className="grid grid-cols-2 gap-2">
                                    <div className="space-y-1">
                                      <Label className="text-[11px] text-muted-foreground">
                                        Period
                                      </Label>
                                      <Input
                                        value={parsedStructured.period ?? ""}
                                        placeholder="YYYY-MM"
                                        onChange={(e) =>
                                          applyStructuredUpdate((prev) => ({
                                            ...prev,
                                            period: e.target.value.trim() ? e.target.value : null,
                                          }))
                                        }
                                        className="h-8 text-xs font-mono"
                                      />
                                    </div>
                                    <div className="space-y-1">
                                      <Label className="text-[11px] text-muted-foreground">
                                        Currency
                                      </Label>
                                      <Input
                                        value={parsedStructured.currency ?? ""}
                                        placeholder="DKK / EUR"
                                        onChange={(e) =>
                                          applyStructuredUpdate((prev) => ({
                                            ...prev,
                                            currency: e.target.value.trim()
                                              ? e.target.value.toUpperCase()
                                              : null,
                                          }))
                                        }
                                        className="h-8 text-xs font-mono"
                                      />
                                    </div>
                                  </div>
                                  <div className="sm:col-span-3 space-y-1">
                                    <Label className="text-[11px] text-muted-foreground">
                                      Summary (English, zero PII)
                                    </Label>
                                    <Input
                                      value={parsedStructured.summary ?? ""}
                                      placeholder="1-sentence English summary..."
                                      onChange={(e) =>
                                        applyStructuredUpdate((prev) => ({
                                          ...prev,
                                          summary: e.target.value,
                                        }))
                                      }
                                      className="h-8 text-xs"
                                    />
                                  </div>
                                </div>

                                {/* Editable Structured Template Details */}
                                {(() => {
                                  const activeDocType =
                                    parsedStructured.docType || selectedDoc.docType;
                                  const templateDefs = getTemplateFieldsForDocType(
                                    activeDocType,
                                    customTemplates
                                  );
                                  const existingFields = parsedStructured.templateFields || {};
                                  const templateKeySet = new Set(templateDefs.map((d) => d.key));
                                  const extraFieldKeys = Object.keys(existingFields).filter(
                                    (k) => !templateKeySet.has(k)
                                  );
                                  const combinedFields = [
                                    ...templateDefs,
                                    ...extraFieldKeys.map((k) => ({
                                      key: k,
                                      label: getTemplateFieldLabel(activeDocType, k, customTemplates),
                                      hint: "",
                                    })),
                                  ];

                                  return (
                                    <div className="space-y-2">
                                      <div className="flex items-center justify-between">
                                        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                          Structured Template Details ({activeDocType})
                                        </div>
                                        <span className="text-[11px] text-muted-foreground">
                                          Edits sync directly to Markdown & Safe Vault JSON
                                        </span>
                                      </div>

                                      <div className="rounded-lg border border-border overflow-x-auto">
                                        <table className="w-full text-xs">
                                          <tbody className="divide-y divide-border/60">
                                            {combinedFields.map((field) => {
                                              const rawVal = existingFields[field.key];
                                              const displayVal =
                                                rawVal === null || rawVal === undefined
                                                  ? ""
                                                  : String(rawVal);

                                              return (
                                                <tr key={field.key}>
                                                  <td className="px-3 py-1.5 text-muted-foreground font-medium w-[44%] align-middle">
                                                    <div>{field.label}</div>
                                                    {field.hint && (
                                                      <div className="text-[10px] text-muted-foreground/70">
                                                        {field.hint}
                                                      </div>
                                                    )}
                                                  </td>
                                                  <td className="px-2 py-1">
                                                    <Input
                                                      value={displayVal}
                                                      placeholder="—"
                                                      onChange={(e) => {
                                                        const nextVal = parseTemplateInputValue(
                                                          e.target.value,
                                                          false
                                                        );
                                                        applyStructuredUpdate((prev) => ({
                                                          ...prev,
                                                          templateFields: {
                                                            ...prev.templateFields,
                                                            [field.key]: nextVal,
                                                          },
                                                        }));
                                                      }}
                                                      onBlur={(e) => {
                                                        const nextVal = parseTemplateInputValue(
                                                          e.target.value,
                                                          true
                                                        );
                                                        if (nextVal !== existingFields[field.key]) {
                                                          applyStructuredUpdate((prev) => ({
                                                            ...prev,
                                                            templateFields: {
                                                              ...prev.templateFields,
                                                              [field.key]: nextVal,
                                                            },
                                                          }));
                                                        }
                                                      }}
                                                      className="h-7 text-xs font-mono tabular-nums text-right"
                                                    />
                                                  </td>
                                                </tr>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>

                                      {/* Inline Add Custom Field */}
                                      <div className="flex flex-wrap items-center gap-2 pt-1">
                                        <Input
                                          value={newFieldLabel}
                                          onChange={(e) => setNewFieldLabel(e.target.value)}
                                          placeholder="New field label (e.g. Overtime Pay)"
                                          className="h-7 text-xs flex-1 min-w-[150px]"
                                        />
                                        <Input
                                          value={newFieldValue}
                                          onChange={(e) => setNewFieldValue(e.target.value)}
                                          placeholder="Value"
                                          className="h-7 text-xs w-36 font-mono"
                                        />
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          disabled={!newFieldLabel.trim()}
                                          onClick={() => {
                                            const label = newFieldLabel.trim();
                                            if (!label) return;
                                            const existingKeys = combinedFields.map((f) => f.key);
                                            const key = slugifyFieldKey(label, existingKeys);
                                            const val = parseTemplateInputValue(
                                              newFieldValue,
                                              true
                                            );
                                            applyStructuredUpdate((prev) => ({
                                              ...prev,
                                              templateFields: {
                                                ...prev.templateFields,
                                                [key]: val ?? newFieldValue.trim(),
                                              },
                                            }));
                                            setNewFieldLabel("");
                                            setNewFieldValue("");
                                          }}
                                          className="h-7 text-[11px] gap-1"
                                        >
                                          <Plus className="h-3 w-3" />
                                          Add Field
                                        </Button>
                                      </div>
                                    </div>
                                  );
                                })()}

                                {/* Editable Additional Notable Facts */}
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between">
                                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                      Additional Notable Facts
                                    </div>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() =>
                                        applyStructuredUpdate((prev) => ({
                                          ...prev,
                                          extraFacts: [
                                            ...prev.extraFacts,
                                            { label: "", value: "" },
                                          ],
                                        }))
                                      }
                                      className="h-6 px-2 text-[11px] gap-1"
                                    >
                                      <Plus className="h-3 w-3" />
                                      Add Fact
                                    </Button>
                                  </div>

                                  {(parsedStructured.extraFacts || []).length === 0 ? (
                                    <p className="text-[11px] text-muted-foreground italic">
                                      No extra facts extracted. Click Add Fact if anything important outside the template should be stored.
                                    </p>
                                  ) : (
                                    <div className="space-y-1.5">
                                      {(parsedStructured.extraFacts || []).map((ef, idx) => (
                                        <div key={idx} className="flex items-center gap-2">
                                          <Input
                                            value={ef.label}
                                            placeholder="Fact label"
                                            onChange={(e) => {
                                              const nextLabel = e.target.value;
                                              applyStructuredUpdate((prev) => ({
                                                ...prev,
                                                extraFacts: prev.extraFacts.map((item, i) =>
                                                  i === idx ? { ...item, label: nextLabel } : item
                                                ),
                                              }));
                                            }}
                                            className="h-7 text-xs flex-1"
                                          />
                                          <Input
                                            value={ef.value}
                                            placeholder="Value"
                                            onChange={(e) => {
                                              const nextValue = e.target.value;
                                              applyStructuredUpdate((prev) => ({
                                                ...prev,
                                                extraFacts: prev.extraFacts.map((item, i) =>
                                                  i === idx ? { ...item, value: nextValue } : item
                                                ),
                                              }));
                                            }}
                                            className="h-7 text-xs flex-1 font-mono"
                                          />
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            onClick={() =>
                                              applyStructuredUpdate((prev) => ({
                                                ...prev,
                                                extraFacts: prev.extraFacts.filter(
                                                  (_, i) => i !== idx
                                                ),
                                              }))
                                            }
                                            className="h-7 w-7 p-0 text-rose-500 hover:bg-rose-500/10"
                                            aria-label="Remove fact"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </Button>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>

                                {/* Legacy Key Figures / Line Items / Notes (for previously parsed docs) */}
                                {parsedStructured.keyFigures &&
                                  parsedStructured.keyFigures.length > 0 && (
                                    <div className="space-y-1.5">
                                      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                        Key Figures (Legacy)
                                      </div>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {parsedStructured.keyFigures.map((kf, idx) => (
                                          <div
                                            key={idx}
                                            className="rounded-lg border border-border/70 bg-muted/25 px-3 py-2 flex items-center justify-between gap-2"
                                          >
                                            <span className="text-xs text-muted-foreground truncate">
                                              {kf.label}
                                            </span>
                                            <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                                              {kf.value ||
                                                (kf.amount !== null
                                                  ? `${kf.amount} ${kf.currency || ""}`
                                                  : "—")}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                {parsedStructured.lineItems &&
                                  parsedStructured.lineItems.length > 0 && (
                                    <div className="space-y-1.5">
                                      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                        Line Items (Legacy)
                                      </div>
                                      <div className="rounded-lg border border-border overflow-x-auto">
                                        <table className="w-full text-xs">
                                          <thead className="bg-muted/60 border-b border-border">
                                            <tr>
                                              <th className="px-3 py-1.5 text-left font-medium">
                                                Item
                                              </th>
                                              <th className="px-3 py-1.5 text-left font-medium">
                                                Kind
                                              </th>
                                              <th className="px-3 py-1.5 text-right font-medium">
                                                Amount
                                              </th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-border/60">
                                            {parsedStructured.lineItems.map((li, idx) => (
                                              <tr key={idx}>
                                                <td className="px-3 py-1.5">{li.label}</td>
                                                <td className="px-3 py-1.5">
                                                  <Badge
                                                    variant="outline"
                                                    className="text-[10px] uppercase"
                                                  >
                                                    {li.kind}
                                                  </Badge>
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                                  {li.amount !== null
                                                    ? `${li.amount} ${li.currency || ""}`
                                                    : "—"}
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  )}

                                {parsedStructured.notes && parsedStructured.notes.length > 0 && (
                                  <div className="space-y-1.5">
                                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                      Notes (Legacy)
                                    </div>
                                    <ul className="list-disc pl-5 space-y-1 text-xs text-muted-foreground">
                                      {parsedStructured.notes.map((n, idx) => (
                                        <li key={idx}>{n}</li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </TabsContent>
                      )}

                      <TabsContent value="raw" className="mt-3">
                        <textarea
                          value={editableText}
                          onChange={(e) => setEditableText(e.target.value)}
                          rows={16}
                          className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-xs font-mono leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                      </TabsContent>

                      {selectedDoc.status !== "extracted" && (
                        <TabsContent value="compare" className="mt-3">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <div className="text-[11px] font-medium text-muted-foreground">
                                {selectedDoc.status === "censored_deterministic"
                                  ? "Step 1: Extracted Text (Uncensored)"
                                  : "Step 2: Rule-Censored Text (Pre-AI)"}
                              </div>
                              <pre className="rounded-xl border border-border bg-muted/20 p-3 text-[11px] font-mono whitespace-pre-wrap max-h-[380px] overflow-y-auto">
                                {selectedDoc.status === "censored_deterministic"
                                  ? selectedDoc.extractedText
                                  : selectedDoc.deterministicText || selectedDoc.extractedText}
                              </pre>
                            </div>
                            <div className="space-y-1">
                              <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                                {selectedDoc.status === "censored_deterministic"
                                  ? "Step 2: Rule-Censored Output"
                                  : "Step 3: English AI-Parsed Markdown"}
                              </div>
                              <pre className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 text-[11px] font-mono whitespace-pre-wrap max-h-[380px] overflow-y-auto">
                                {editableText}
                              </pre>
                            </div>
                          </div>
                        </TabsContent>
                      )}
                    </Tabs>

                    {/* Stage Approval Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
                      <div className="text-xs text-muted-foreground">
                        {selectedDoc.status === "extracted" ? (
                          <span className="flex items-center gap-1.5">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Step 1 ready — approve extraction to run deterministic PII rules
                          </span>
                        ) : selectedDoc.status === "censored_deterministic" ? (
                          <span className="text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Step 2 ready — approve censoring before sending to local Ollama AI
                          </span>
                        ) : selectedDoc.approvedAt && !hasUnsavedEdits ? (
                          <span className="text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Vault Approved {new Date(selectedDoc.approvedAt).toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-cyan-700 dark:text-cyan-300 flex items-center gap-1.5">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Step 3 ready — approve final output for the Safe Vault
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleSaveEdits}
                          disabled={savingDoc || !hasUnsavedEdits}
                          className="gap-1.5 text-xs"
                        >
                          <Save className="h-3.5 w-3.5" />
                          Save Edits
                        </Button>

                        {selectedDoc.status === "extracted" && (
                          <Button
                            size="sm"
                            onClick={handleApproveExtractionAndCensor}
                            disabled={censoring || !editableText.trim()}
                            className="bg-primary text-primary-foreground hover:bg-primary/90 font-medium gap-1.5 text-xs"
                          >
                            {censoring ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Running Rule Censor...
                              </>
                            ) : (
                              <>
                                Approve Extraction & Run Rule Censor
                                <ArrowRight className="h-3.5 w-3.5" />
                              </>
                            )}
                          </Button>
                        )}

                        {selectedDoc.status === "censored_deterministic" && (
                          <div className="flex flex-wrap items-center gap-2">
                            <NativeSelect
                              aria-label="Template document type"
                              value={step3DocType}
                              onChange={(e) => setStep3DocType(e.target.value as DocType)}
                              disabled={aiParsing}
                              className="h-8 w-auto px-2 text-xs"
                            >
                              {DOC_TYPE_KEYS.map((key) => (
                                <option key={key} value={key}>
                                  Template: {DOC_TYPE_LABELS[key] || key}
                                </option>
                              ))}
                            </NativeSelect>
                            <Button
                              size="sm"
                              onClick={handleApproveCensorAndRunAi}
                              disabled={aiParsing || !editableText.trim()}
                              className="bg-primary text-primary-foreground hover:bg-primary/90 font-medium gap-1.5 text-xs"
                            >
                              {aiParsing ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  Extracting Structured Template...
                                </>
                              ) : (
                                <>
                                  Approve Censoring & Run Local AI
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </>
                              )}
                            </Button>
                          </div>
                        )}

                        {selectedDoc.status === "redacted" && (
                          <Button
                            size="sm"
                            onClick={handleApproveVault}
                            disabled={savingDoc || !editableText.trim()}
                            className="bg-primary text-primary-foreground hover:bg-primary/90 font-medium gap-1.5 text-xs"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Approve for Safe Vault
                          </Button>
                        )}

                        {(selectedDoc.status === "approved" || selectedDoc.status === "analyzed") &&
                          (isDocApproved ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={handleRevokeApproval}
                              disabled={savingDoc}
                              className="gap-1.5 text-xs text-amber-700 dark:text-amber-300 border-amber-500/40"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Revoke Vault Approval
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              onClick={handleApproveVault}
                              disabled={savingDoc || !editableText.trim()}
                              className="bg-primary text-primary-foreground hover:bg-primary/90 font-medium gap-1.5 text-xs"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Re-approve for Safe Vault
                            </Button>
                          ))}
                      </div>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Bottom Section: Future MCP-Safe Vault Payload Inspector */}
        <SafeVaultInspectorCard safeVault={safeVault} />
      </div>

      <ConfirmDialog
        open={confirmDeleteDoc !== null}
        onOpenChange={(open) => !open && setConfirmDeleteDoc(null)}
        title="Delete Vault Document?"
        description={
          confirmDeleteDoc
            ? `Permanently delete "${confirmDeleteDoc.title}" and all extracted/approved stages?`
            : ""
        }
        confirmLabel="Delete Document"
        onConfirm={async () => {
          if (confirmDeleteDoc) {
            await handleDeleteDoc(confirmDeleteDoc.id);
          }
        }}
      />
    </AppShell>
  );
}
