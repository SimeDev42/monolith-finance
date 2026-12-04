export type DocType =
  | "paycheck"
  | "su"
  | "rent"
  | "invoice"
  | "receipt"
  | "tax"
  | "utility"
  | "bank_statement"
  | "contract"
  | "insurance"
  | "other";

export type DocStatus = "extracted" | "censored_deterministic" | "redacted" | "approved" | "analyzed";

export interface DocRow {
  id: number;
  title: string;
  englishTitle?: string | null;
  docType: DocType;
  periodMonth: string | null;
  originalFilename: string;
  status: DocStatus;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  redactionCount: number;
}

export interface RedactionLogItem {
  type: string;
  placeholder: string;
  count: number;
}

export interface StructuredKeyFigure {
  label: string;
  value: string;
  amount: number | null;
  currency: string | null;
}

export interface StructuredLineItem {
  label: string;
  amount: number | null;
  currency: string | null;
  kind: "income" | "expense" | "tax" | "deduction" | "info";
}

export interface StructuredExtraFact {
  label: string;
  value: string;
}

export interface StructuredDocumentData {
  englishTitle?: string;
  docType?: string;
  period?: string | null;
  currency?: string | null;
  summary?: string;
  templateFields?: Record<string, string | number | boolean | null>;
  extraFacts?: StructuredExtraFact[];
  keyFigures?: StructuredKeyFigure[];
  lineItems?: StructuredLineItem[];
  notes?: string[];
}

export interface DocDetail {
  id: number;
  title: string;
  docType: DocType;
  periodMonth: string | null;
  originalFilename: string;
  extractedText: string;
  deterministicText: string;
  redactedMarkdown: string;
  structuredData: string;
  redactionLog: string;
  approvedMarkdown: string | null;
  approvedStructuredData: string | null;
  approvedHash: string | null;
  approvedAt: string | null;
  status: DocStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SafeVaultPayload {
  count: number;
  documents: Array<{
    id: number;
    title: string;
    docType: string;
    periodMonth: string | null;
    approvedAt: string | null;
    approvedHash: string;
    markdown: string;
    structured: StructuredDocumentData;
  }>;
}

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  paycheck: "Paycheck / Payslip",
  su: "Grants & Benefits",
  rent: "Rent / Housing",
  invoice: "Invoice",
  receipt: "Receipt",
  tax: "Tax Filing",
  utility: "Utility & Bills",
  bank_statement: "Bank Statement",
  contract: "Contract",
  insurance: "Insurance",
  other: "Other",
};

export function statusBadgeProps(status: DocStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "approved":
    case "analyzed":
      return {
        label: "Vault Approved",
        className:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
      };
    case "redacted":
      return {
        label: "Step 3: AI Parsed",
        className: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30",
      };
    case "censored_deterministic":
      return {
        label: "Step 2: Rule Censored",
        className: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
      };
    default:
      return {
        label: "Step 1: Extracted",
        className: "bg-muted text-muted-foreground border-border",
      };
  }
}
