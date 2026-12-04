import { describe, expect, it } from "vitest";
import { convertLayoutTextToBasicMarkdown } from "./extract";
import { cleanExtractedMarkdown } from "./markdown-clean";
import {
  normalizeRedactedPlaceholders,
  scrubDeterministicPii,
  scrubStructuredDataValues,
  sha256Hex,
} from "./redact";
import { getTemplatePromptSpec, renderStructuredMarkdown } from "./templates";
import { buildOllamaStructuredSchema, slugifyFieldKey } from "./templates";

describe("document PII redaction & markdown formatting", () => {
  it("redacts Danish CPR, Italian Codice Fiscale, IBAN, Danish reg+konto, CVR, email, and phone as [REDACTED]", () => {
    const input = [
      "Employee CPR: 011095-1234",
      "Italian CF: RSSMRA85T10A562S",
      "Salary Account: 5050-1234567890",
      "EUR IBAN: IT60 X054 2811 1010 0000 0123 456",
      "Employer CVR-nr.: 12345678",
      "Contact: mario.rossi@example.dk | +45 12 34 56 78",
    ].join("\n");

    const { text, log } = scrubDeterministicPii(input);

    expect(text).not.toContain("011095-1234");
    expect(text).not.toContain("RSSMRA85T10A562S");
    expect(text).not.toContain("5050-1234567890");
    expect(text).not.toContain("IT60 X054 2811 1010 0000 0123 456");
    expect(text).not.toContain("12345678");
    expect(text).not.toContain("mario.rossi@example.dk");
    expect(text).not.toContain("+45 12 34 56 78");
    expect(text).toContain("[REDACTED]");
    expect(text).not.toContain("[CPR]");
    expect(text).not.toContain("[IBAN_1]");
    expect(log.length).toBeGreaterThanOrEqual(7);
    expect(log.every((item) => item.placeholder === "[REDACTED]")).toBe(true);
  });

  it("redacts Personal Blocklist entries longest-first and case-insensitively with [REDACTED]", () => {
    const input =
      "Lønseddel for Mario Rossi\nAdresse: Nørrebrogade 123, 2200 København N\nArbejdsgiver: Nordic Tech ApS";
    const blocklist = ["Mario", "Mario Rossi", "Nørrebrogade 123, 2200 København N", "Nordic Tech ApS"];

    const { text, log } = scrubDeterministicPii(input, blocklist);

    expect(text).not.toContain("Mario Rossi");
    expect(text).not.toContain("Mario");
    expect(text).not.toContain("Nørrebrogade 123");
    expect(text).not.toContain("Nordic Tech ApS");
    expect(text).toContain("[REDACTED]");
    expect(log.some((item) => item.type === "personal_blocklist" && item.placeholder === "[REDACTED]")).toBe(true);
  });

  it("preserves monetary amounts, tax percentages, and dates untouched", () => {
    const input = [
      "Lønperiode: 2026-10-01 til 2026-10-31",
      "Udbetalingsdato: 31.10.2026",
      "Bruttoløn: 18.500,00 DKK",
      "AM-bidrag (8%): -1.480,00 DKK",
      "A-skat (38%): -4.560,00 DKK",
      "Månedligt fradrag: 4.140,00 kr.",
      "Nettoløn til udbetaling: 12.460,00 DKK",
    ].join("\n");

    const { text } = scrubDeterministicPii(input, ["Some Employer"]);

    expect(text).toBe(input);
  });

  it("converts layout-preserved multi-column text into Markdown tables and headings", () => {
    const raw = [
      "LØNOG SKAT:",
      "Bruttoløn                18.500,00 DKK",
      "AM-bidrag 8%             -1.480,00 DKK",
      "Nettoløn                 12.460,00 DKK",
    ].join("\n");

    const md = convertLayoutTextToBasicMarkdown(raw, "Oktober Lønseddel");

    expect(md).toContain("# Oktober Lønseddel");
    expect(md).toContain("## LØNOG SKAT");
    expect(md).toContain("| Bruttoløn | 18.500,00 DKK |");
    expect(md).toContain("| Nettoløn | 12.460,00 DKK |");
  });

  it("produces stable SHA-256 hashes for approval verification", () => {
    const h1 = sha256Hex("## Approved Paycheck\nNet: 12.460,00 DKK");
    const h2 = sha256Hex("## Approved Paycheck\nNet: 12.460,00 DKK");
    const h3 = sha256Hex("## Approved Paycheck\nNet: 99.999,00 DKK");

    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
    expect(h1).not.toBe(h3);
  });

  it("normalizes all bracketed placeholders to [REDACTED] while preserving Markdown links and checkboxes", () => {
    const input = [
      "Name: [NAME_1] | Company: [COMPANY_NAME] | Zip: [Postal Code] | CPR: [CPR]",
      "Reference: [See Portal](https://example.com)",
      "- [ ] Review item",
      "- [x] Approved item",
    ].join("\n");

    const normalized = normalizeRedactedPlaceholders(input);

    expect(normalized).toContain("Name: [REDACTED] | Company: [REDACTED] | Zip: [REDACTED] | CPR: [REDACTED]");
    expect(normalized).toContain("[See Portal](https://example.com)");
    expect(normalized).toContain("- [ ] Review item");
    expect(normalized).toContain("- [x] Approved item");
  });

  it("renders standardized English Markdown from a typed document template", () => {
    const spec = getTemplatePromptSpec("paycheck");
    expect(spec).toContain('"grossPay"');
    expect(spec).toContain('"ytdGrossPay"');

    const md = renderStructuredMarkdown({
      englishTitle: "October 2026 Payslip",
      docType: "paycheck",
      period: "2026-10",
      currency: "DKK",
      summary: "Monthly student assistant payslip from [REDACTED].",
      templateFields: {
        grossPay: 15000,
        amBidrag: 1200,
        netPay: 9850,
        taxRatePct: 38,
      },
      keyFigures: [{ label: "Net Pay", value: "9,850.00 DKK", amount: 9850, currency: "DKK" }],
      lineItems: [
        { label: "Base Hourly Pay", amount: 15000, currency: "DKK", kind: "income" },
        { label: "AM-bidrag (8%)", amount: -1200, currency: "DKK", kind: "tax" },
      ],
      notes: ["Holiday pay accrued separately."],
    });

    expect(md).toContain("# October 2026 Payslip");
    expect(md).toContain("## Structured Template Details");
    expect(md).toContain("| Gross Pay | 15,000.00 DKK |");
    expect(md).toContain("| Tax Rate % (Trækprocent) | 38.00 |");
    expect(md).toContain("| Base Hourly Pay | income | 15,000.00 DKK |");
    expect(md).toContain("- Holiday pay accrued separately.");
  });

  it("converts HTML tables, inline tags, and image stubs into pure GFM Markdown", () => {
    const htmlInput = [
      "![](img_p1_1.png)",
      "",
      "# PAYSLIP",
      "",
      "<table>",
      "<tr><th>Item</th><th colspan=\"2\">Amount</th></tr>",
      "<tr><td><strong>Gross<br/>Salary</strong></td><td>15.000,00</td><td>DKK</td></tr>",
      "</table>",
    ].join("\n");

    const cleaned = cleanExtractedMarkdown(htmlInput);

    expect(cleaned).not.toContain("<table");
    expect(cleaned).not.toContain("<tr>");
    expect(cleaned).not.toContain("<td>");
    expect(cleaned).not.toContain("<br");
    expect(cleaned).not.toContain("img_p1_1.png");
    expect(cleaned).toContain("| Item | Amount |  |");
    expect(cleaned).toContain("| **Gross Salary** | 15.000,00 | DKK |");
  });

  it("slugifies field labels into unique camelCase keys", () => {
    expect(slugifyFieldKey("Bonus Amount")).toBe("bonusAmount");
    expect(slugifyFieldKey("Feriepenge (Holiday Pay)")).toBe("feriepengeHolidayPay");
    expect(slugifyFieldKey("Bonus Amount", ["bonusAmount"])).toBe("bonusAmount2");
    expect(slugifyFieldKey("123 Fee")).toBe("field123Fee");
  });

  it("builds strict Ollama JSON schema and supports custom templates & extraFacts", () => {
    const customTemplates = {
      contract: [
        { key: "monthlyFee", label: "Monthly Fee", hint: "Numeric major units" },
        { key: "bindingMonths", label: "Binding Months", hint: "Integer months" },
      ],
    };

    const spec = getTemplatePromptSpec("contract", customTemplates);
    expect(spec).toContain('"monthlyFee"');
    expect(spec).toContain('"bindingMonths"');

    const schema = buildOllamaStructuredSchema("contract", customTemplates) as {
      required: string[];
      properties: {
        templateFields: {
          required: string[];
          properties: Record<string, unknown>;
        };
        extraFacts: {
          type: string;
        };
      };
    };

    expect(schema.required).toEqual([
      "englishTitle",
      "docType",
      "period",
      "currency",
      "summary",
      "templateFields",
      "extraFacts",
    ]);
    expect(schema.properties.templateFields.required).toEqual(["monthlyFee", "bindingMonths"]);
    expect(schema.properties.templateFields.properties).toHaveProperty("monthlyFee");
    expect(schema.properties.extraFacts.type).toBe("array");

    const md = renderStructuredMarkdown(
      {
        englishTitle: "Fiber Internet Contract",
        docType: "contract",
        period: "2026-11",
        currency: "DKK",
        summary: "Standard fiber subscription contract.",
        templateFields: {
          monthlyFee: 349,
          bindingMonths: 6,
        },
        extraFacts: [
          { label: "Speed Tier", value: "1000/1000 Mbps" },
          { label: "Setup Fee", value: "0 DKK" },
        ],
      },
      customTemplates
    );

    expect(md).toContain("## Structured Template Details");
    expect(md).toContain("| Monthly Fee | 349.00 DKK |");
    expect(md).toContain("| Binding Months | 6.00 |");
    expect(md).toContain("## Additional Notable Facts");
    expect(md).toContain("| Speed Tier | 1000/1000 Mbps |");
    expect(md).toContain("| Setup Fee | 0 DKK |");
  });

  it("redacts Danish Æ/Ø/Å blocklist terms, lowercase IBANs, and contextual local phones while preserving [DKK]/[Page 2]", () => {
    const input = [
      "Lejer: Åse Østergaard i Århus C",
      "konto: dk50 0040 0440 1162 43",
      "Tlf.: 20 30 40 50",
      "Amount: 4,200.00 [DKK] [VAT incl.] [Page 2]",
    ].join("\n");

    const { text } = scrubDeterministicPii(input, ["Åse", "Østergaard", "Århus"]);
    const normalized = normalizeRedactedPlaceholders(text);

    expect(normalized).not.toContain("Åse");
    expect(normalized).not.toContain("Østergaard");
    expect(normalized).not.toContain("Århus");
    expect(normalized).not.toContain("dk50");
    expect(normalized).not.toContain("20 30 40 50");
    expect(normalized).toContain("Tlf.: [REDACTED]");
    expect(normalized).toContain("[DKK]");
    expect(normalized).toContain("[VAT incl.]");
    expect(normalized).toContain("[Page 2]");
  });

  it("recursively scrubs JSON structured data via scrubStructuredDataValues without breaking JSON syntax", () => {
    const raw = {
      englishTitle: "Rent Invoice for Østergaard",
      summary: "Contact mario.rossi@example.dk for details [NAME_1].",
      templateFields: {
        landlord: 'Nørrebro "Østergaard" ApS',
        monthlyRent: 8500,
      },
      extraFacts: [{ label: "Phone", value: "Mob: 12 34 56 78" }],
    };

    const { data, log } = scrubStructuredDataValues(raw, ["Østergaard"]);
    const typed = data as typeof raw;

    expect(typed.englishTitle).toBe("Rent Invoice for [REDACTED]");
    expect(typed.summary).toBe("Contact [REDACTED] for details [REDACTED].");
    expect(typed.templateFields.landlord).toBe('Nørrebro "[REDACTED]" ApS');
    expect(typed.templateFields.monthlyRent).toBe(8500);
    expect(typed.extraFacts[0].value).toBe("Mob: [REDACTED]");
    expect(log.length).toBeGreaterThanOrEqual(3);
  });
});
