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

export type TemplateFieldValue = string | number | boolean | null;

export interface StructuredDocumentData {
  englishTitle: string;
  docType: string;
  period: string | null;
  currency: string | null;
  summary: string;
  templateFields: Record<string, TemplateFieldValue>;
  extraFacts?: StructuredExtraFact[];
  keyFigures?: StructuredKeyFigure[];
  lineItems?: StructuredLineItem[];
  notes?: string[];
}

export interface TemplateFieldDef {
  key: string;
  label: string;
  hint: string;
}

export const DOC_TYPE_KEYS = [
  "paycheck",
  "su",
  "rent",
  "invoice",
  "utility",
  "receipt",
  "tax",
  "contract",
  "insurance",
  "bank_statement",
  "other",
] as const;

export type DocTypeKey = (typeof DOC_TYPE_KEYS)[number];

export type CustomTemplatesMap = Partial<Record<string, TemplateFieldDef[]>>;

export const DOC_TEMPLATE_FIELDS: Record<string, TemplateFieldDef[]> = {
  paycheck: [
    { key: "period", label: "Pay Period", hint: "YYYY-MM or date range" },
    { key: "payDate", label: "Pay Date", hint: "YYYY-MM-DD" },
    { key: "currency", label: "Currency", hint: "DKK or EUR" },
    { key: "employmentType", label: "Role / Employment Type", hint: "Translated English job role (no company name)" },
    { key: "grossPay", label: "Gross Pay", hint: "Numeric major units" },
    { key: "amBidrag", label: "Labor Market Contribution (AM-bidrag)", hint: "Numeric major units" },
    { key: "taxableIncome", label: "Taxable Income (A-indkomst)", hint: "Numeric major units" },
    { key: "withholdingTax", label: "Withholding Tax (A-skat)", hint: "Numeric major units" },
    { key: "taxRatePct", label: "Tax Rate % (Trækprocent)", hint: "Percentage number e.g. 38" },
    { key: "monthlyAllowance", label: "Monthly Tax Allowance (Fradrag)", hint: "Numeric major units" },
    { key: "atp", label: "ATP Contribution", hint: "Numeric major units" },
    { key: "pensionEmployee", label: "Pension (Employee)", hint: "Numeric major units" },
    { key: "pensionEmployer", label: "Pension (Employer)", hint: "Numeric major units" },
    { key: "netPay", label: "Net Pay (Paid Out)", hint: "Numeric major units" },
    { key: "hoursWorked", label: "Hours Worked", hint: "Numeric hours" },
    { key: "hourlyRate", label: "Hourly Rate", hint: "Numeric major units" },
    { key: "holidayPayEarned", label: "Holiday Pay Earned (Feriepenge)", hint: "Numeric major units" },
    { key: "ytdGrossPay", label: "YTD Gross Pay", hint: "Year-to-date gross pay" },
    { key: "ytdTaxPaid", label: "YTD Tax Paid", hint: "Year-to-date tax paid" },
  ],
  su: [
    { key: "year", label: "Year", hint: "YYYY" },
    { key: "period", label: "Period", hint: "YYYY-MM" },
    { key: "currency", label: "Currency", hint: "DKK" },
    { key: "monthlyGrantGross", label: "Monthly Grant (Gross)", hint: "Numeric major units" },
    { key: "taxWithheld", label: "Tax Withheld", hint: "Numeric major units" },
    { key: "monthlyGrantNet", label: "Monthly Grant (Net)", hint: "Numeric major units" },
    { key: "suLoanMonthly", label: "SU Loan Monthly", hint: "Numeric major units" },
    { key: "remainingClips", label: "Remaining SU Clips (Klip)", hint: "Integer count" },
    { key: "annualFribeloebLimit", label: "Annual Fribeløb Cap", hint: "Numeric major units" },
    { key: "monthlyFribeloebLimit", label: "Monthly Fribeløb Cap", hint: "Numeric major units" },
    { key: "livingStatus", label: "Living Status", hint: "Away from parents / With parents" },
  ],
  rent: [
    { key: "period", label: "Period", hint: "YYYY-MM or contract start" },
    { key: "currency", label: "Currency", hint: "DKK or EUR" },
    { key: "contractType", label: "Contract Type", hint: "Unlimited / Fixed-term" },
    { key: "moveInDate", label: "Move-In Date", hint: "YYYY-MM-DD" },
    { key: "noticePeriodMonths", label: "Notice Period (Months)", hint: "Number of months" },
    { key: "baseRent", label: "Base Rent (Husleje)", hint: "Numeric major units" },
    { key: "acontoHeating", label: "Aconto Heating", hint: "Numeric major units" },
    { key: "acontoWater", label: "Aconto Water", hint: "Numeric major units" },
    { key: "acontoElectricity", label: "Aconto Electricity", hint: "Numeric major units" },
    { key: "otherFees", label: "Other Housing Fees", hint: "Numeric major units" },
    { key: "totalMonthlyHousing", label: "Total Monthly Housing", hint: "Numeric major units" },
    { key: "depositAmount", label: "Deposit", hint: "Numeric major units" },
    { key: "prepaidRent", label: "Prepaid Rent", hint: "Numeric major units" },
  ],
  invoice: [
    { key: "issueDate", label: "Issue Date", hint: "YYYY-MM-DD" },
    { key: "dueDate", label: "Due Date", hint: "YYYY-MM-DD" },
    { key: "period", label: "Billing Period", hint: "YYYY-MM or range" },
    { key: "currency", label: "Currency", hint: "DKK or EUR" },
    { key: "category", label: "Category", hint: "e.g. Mobile, Internet, Tuition, Service" },
    { key: "subtotal", label: "Subtotal (Excl. VAT)", hint: "Numeric major units" },
    { key: "vatAmount", label: "VAT Amount", hint: "Numeric major units" },
    { key: "vatRatePct", label: "VAT Rate %", hint: "Percentage number" },
    { key: "totalAmount", label: "Total Due", hint: "Numeric major units" },
    { key: "consumptionQuantity", label: "Consumption Quantity", hint: "Numeric if applicable" },
    { key: "consumptionUnit", label: "Consumption Unit", hint: "kWh, m3, GB, etc." },
  ],
  utility: [
    { key: "issueDate", label: "Issue Date", hint: "YYYY-MM-DD" },
    { key: "dueDate", label: "Due Date", hint: "YYYY-MM-DD" },
    { key: "period", label: "Billing Period", hint: "YYYY-MM or range" },
    { key: "currency", label: "Currency", hint: "DKK or EUR" },
    { key: "category", label: "Utility Type", hint: "Electricity, Heating, Water, Internet" },
    { key: "subtotal", label: "Subtotal (Excl. VAT)", hint: "Numeric major units" },
    { key: "vatAmount", label: "VAT Amount", hint: "Numeric major units" },
    { key: "vatRatePct", label: "VAT Rate %", hint: "Percentage number" },
    { key: "totalAmount", label: "Total Due", hint: "Numeric major units" },
    { key: "consumptionQuantity", label: "Usage Quantity", hint: "Numeric if shown" },
    { key: "consumptionUnit", label: "Usage Unit", hint: "kWh, m3, GJ, etc." },
  ],
  receipt: [
    { key: "date", label: "Purchase Date", hint: "YYYY-MM-DD" },
    { key: "currency", label: "Currency", hint: "DKK or EUR" },
    { key: "merchantCategory", label: "Category", hint: "Groceries, Electronics, Pharmacy, Dining, etc." },
    { key: "totalAmount", label: "Total Paid", hint: "Numeric major units" },
    { key: "vatAmount", label: "VAT Amount", hint: "Numeric major units" },
    { key: "paymentMethod", label: "Payment Method", hint: "Card / MobilePay / Cash (no card digits)" },
    { key: "warrantyMonths", label: "Warranty (Months)", hint: "Integer if mentioned" },
  ],
  tax: [
    { key: "taxYear", label: "Tax Year", hint: "YYYY" },
    { key: "assessmentType", label: "Assessment Type", hint: "Preliminary (Forskud) / Final (Årsopgørelse) / 730" },
    { key: "currency", label: "Currency", hint: "DKK or EUR" },
    { key: "reportedIncome", label: "Reported Annual Income", hint: "Numeric major units" },
    { key: "taxRatePct", label: "Tax Rate %", hint: "Percentage number" },
    { key: "totalAllowances", label: "Total Deductions / Allowances", hint: "Numeric major units" },
    { key: "totalTaxAssessed", label: "Total Tax Assessed", hint: "Numeric major units" },
    { key: "refundOrOwed", label: "Refund (+) or Tax Owed (-)", hint: "Signed numeric major units" },
  ],
  contract: [
    { key: "effectiveDate", label: "Effective Date", hint: "YYYY-MM-DD" },
    { key: "endDate", label: "End / Expiry Date", hint: "YYYY-MM-DD or Unlimited" },
    { key: "contractType", label: "Contract Type", hint: "Employment, Subscription, Lease, Service, etc." },
    { key: "renewalCadence", label: "Renewal Cadence", hint: "monthly / yearly / one-time / auto-renewing" },
    { key: "noticePeriod", label: "Notice Period", hint: "Cancellation or termination notice terms" },
    { key: "monthlyCost", label: "Monthly Cost / Salary", hint: "Numeric major units" },
    { key: "totalValue", label: "Total Contract Value", hint: "Numeric major units" },
    { key: "currency", label: "Currency", hint: "DKK or EUR" },
    { key: "keyObligations", label: "Key Terms / Obligations", hint: "Concise anonymized English summary" },
  ],
  insurance: [
    { key: "policyType", label: "Policy Type", hint: "Health, Contents, Liability, Travel, Accident, etc." },
    { key: "effectiveDate", label: "Effective Date", hint: "YYYY-MM-DD" },
    { key: "renewalDate", label: "Renewal / Expiry Date", hint: "YYYY-MM-DD" },
    { key: "currency", label: "Currency", hint: "DKK or EUR" },
    { key: "premiumAmount", label: "Premium Amount", hint: "Numeric major units" },
    { key: "billingCadence", label: "Billing Cadence", hint: "monthly / quarterly / yearly" },
    { key: "deductible", label: "Deductible (Selvrisiko)", hint: "Numeric major units" },
    { key: "coverageLimit", label: "Coverage Limit", hint: "Numeric major units or summary" },
    { key: "noticePeriod", label: "Cancellation Notice", hint: "Notice terms in English" },
  ],
  bank_statement: [
    { key: "period", label: "Statement Period", hint: "YYYY-MM or date range" },
    { key: "currency", label: "Currency", hint: "DKK or EUR" },
    { key: "accountType", label: "Account Type", hint: "Checking / Savings / Credit (no IBAN/digits)" },
    { key: "openingBalance", label: "Opening Balance", hint: "Numeric major units" },
    { key: "closingBalance", label: "Closing Balance", hint: "Numeric major units" },
    { key: "totalInflows", label: "Total Inflows", hint: "Numeric major units" },
    { key: "totalOutflows", label: "Total Outflows", hint: "Numeric major units" },
    { key: "interestEarned", label: "Interest Earned", hint: "Numeric major units" },
    { key: "feesCharged", label: "Fees Charged", hint: "Numeric major units" },
  ],
  other: [
    { key: "effectiveDate", label: "Effective / Issue Date", hint: "YYYY-MM-DD" },
    { key: "endDate", label: "End / Expiry Date", hint: "YYYY-MM-DD" },
    { key: "renewalCadence", label: "Renewal Cadence", hint: "monthly / yearly / one-time" },
    { key: "costAmount", label: "Amount / Cost", hint: "Numeric major units" },
    { key: "currency", label: "Currency", hint: "DKK or EUR" },
    { key: "noticePeriod", label: "Notice / Cancellation Terms", hint: "English summary" },
  ],
};

export function slugifyFieldKey(label: string, existingKeys?: Iterable<string>): string {
  const words = label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  let base = words
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx === 0) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join("");

  if (!base) {
    base = "customField";
  } else if (/^\d/.test(base)) {
    base = `field${base}`;
  }

  const used = new Set(existingKeys ? Array.from(existingKeys) : []);
  if (!used.has(base)) return base;

  let suffix = 2;
  while (used.has(`${base}${suffix}`)) {
    suffix += 1;
  }
  return `${base}${suffix}`;
}

export function getTemplateFieldsForDocType(
  docType: string,
  customTemplates?: CustomTemplatesMap
): TemplateFieldDef[] {
  const normalized = docType.toLowerCase().trim();
  const custom = customTemplates?.[normalized];
  if (Array.isArray(custom) && custom.length > 0) {
    return custom;
  }
  if (DOC_TEMPLATE_FIELDS[normalized]) return DOC_TEMPLATE_FIELDS[normalized];
  return DOC_TEMPLATE_FIELDS.other;
}

export function getTemplatePromptSpec(
  docType: string,
  customTemplates?: CustomTemplatesMap
): string {
  const fields = getTemplateFieldsForDocType(docType, customTemplates);
  return fields
    .map((f) => `    "${f.key}": ${f.hint ? `${f.hint} ` : ""}(or null if not present)`)
    .join(",\n");
}

export function getTemplateFieldLabel(
  docType: string,
  key: string,
  customTemplates?: CustomTemplatesMap
): string {
  const fields = getTemplateFieldsForDocType(docType, customTemplates);
  const found = fields.find((f) => f.key === key);
  if (found) return found.label;
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
}

export function buildOllamaStructuredSchema(
  docType: string,
  customTemplates?: CustomTemplatesMap
): Record<string, unknown> {
  const fields = getTemplateFieldsForDocType(docType, customTemplates);
  const templateProperties: Record<string, unknown> = {};
  const templateRequired: string[] = [];

  for (const field of fields) {
    templateProperties[field.key] = {
      type: ["string", "number", "boolean", "null"],
    };
    templateRequired.push(field.key);
  }

  return {
    type: "object",
    additionalProperties: false,
    properties: {
      englishTitle: { type: "string" },
      docType: { type: "string" },
      period: { type: ["string", "null"] },
      currency: { type: ["string", "null"] },
      summary: { type: "string" },
      templateFields: {
        type: "object",
        additionalProperties: false,
        properties: templateProperties,
        required: templateRequired,
      },
      extraFacts: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            label: { type: "string" },
            value: { type: "string" },
          },
          required: ["label", "value"],
        },
      },
    },
    required: [
      "englishTitle",
      "docType",
      "period",
      "currency",
      "summary",
      "templateFields",
      "extraFacts",
    ],
  };
}

function escapePipe(val: string): string {
  return val.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function formatAmount(amount: number | null, currency: string | null): string {
  if (amount === null || !Number.isFinite(amount)) return "—";
  const formatted = amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency ? `${formatted} ${currency}` : formatted;
}

/**
 * Deterministically renders a standardized, clean English Markdown sheet from
 * structured template JSON so all Vault documents follow a crisp uniform format.
 */
export function renderStructuredMarkdown(
  data: StructuredDocumentData,
  customTemplates?: CustomTemplatesMap
): string {
  const lines: string[] = [];
  const title = (data.englishTitle || "Financial Document").trim();
  lines.push(`# ${title}`, "");

  const metaParts: string[] = [`**Document Type:** ${data.docType}`];
  if (data.period) metaParts.push(`**Period:** ${data.period}`);
  if (data.currency) metaParts.push(`**Currency:** ${data.currency}`);
  lines.push(metaParts.join(" · "), "");

  if (data.summary?.trim()) {
    lines.push("## Summary", "", data.summary.trim(), "");
  }

  const templateEntries = Object.entries(data.templateFields || {}).filter(
    ([, val]) => val !== null && val !== undefined && String(val).trim() !== ""
  );
  if (templateEntries.length > 0) {
    lines.push("## Structured Template Details", "");
    lines.push("| Field | Value |");
    lines.push("| --- | --- |");
    for (const [key, val] of templateEntries) {
      const label = escapePipe(getTemplateFieldLabel(data.docType, key, customTemplates));
      const renderedVal =
        typeof val === "number"
          ? formatAmount(
              val,
              key.toLowerCase().includes("pct") ||
                key.toLowerCase().includes("hours") ||
                key.toLowerCase().includes("clips") ||
                key.toLowerCase().includes("months")
                ? null
                : data.currency
            )
          : escapePipe(String(val));
      lines.push(`| ${label} | ${renderedVal} |`);
    }
    lines.push("");
  }

  const extraFacts = (data.extraFacts || []).filter(
    (ef) => ef && ef.label?.trim() && ef.value?.trim()
  );
  if (extraFacts.length > 0) {
    lines.push("## Additional Notable Facts", "");
    lines.push("| Fact | Value |");
    lines.push("| --- | --- |");
    for (const ef of extraFacts) {
      lines.push(`| ${escapePipe(ef.label.trim())} | ${escapePipe(ef.value.trim())} |`);
    }
    lines.push("");
  }

  if (data.keyFigures && data.keyFigures.length > 0) {
    lines.push("## Key Figures", "");
    lines.push("| Metric | Value |");
    lines.push("| --- | --- |");
    for (const kf of data.keyFigures) {
      const valStr = kf.value?.trim() || formatAmount(kf.amount, kf.currency || data.currency);
      lines.push(`| ${escapePipe(kf.label)} | ${escapePipe(valStr)} |`);
    }
    lines.push("");
  }

  if (data.lineItems && data.lineItems.length > 0) {
    lines.push("## Line Items", "");
    lines.push("| Item | Category | Amount |");
    lines.push("| --- | --- | --- |");
    for (const li of data.lineItems) {
      lines.push(
        `| ${escapePipe(li.label)} | ${escapePipe(li.kind)} | ${escapePipe(
          formatAmount(li.amount, li.currency || data.currency)
        )} |`
      );
    }
    lines.push("");
  }

  if (data.notes && data.notes.length > 0) {
    lines.push("## Notes", "");
    for (const note of data.notes) {
      if (note.trim()) lines.push(`- ${note.trim()}`);
    }
    lines.push("");
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
