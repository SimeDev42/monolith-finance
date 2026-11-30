import { describe, expect, it } from "vitest";
import { buildCsvExternalId, matchCategoryRule } from "./categorizer";

describe("categorizer", () => {
  const rules = [
    { id: 1, pattern: "netto|fotex", matchField: "both" as const, categoryId: 10, priority: 20, isActive: true },
    { id: 2, pattern: "netto.*mobile", matchField: "both" as const, categoryId: 99, priority: 5, isActive: true },
    { id: 3, pattern: "disabled", matchField: "merchant" as const, categoryId: 50, priority: 1, isActive: false },
  ];

  it("respects priority ordering and ignores inactive rules", () => {
    expect(matchCategoryRule("Netto Nørrebro", "Groceries", rules)).toBe(10);
    expect(matchCategoryRule("Netto Mobile", "Topup", rules)).toBe(99);
    expect(matchCategoryRule("Disabled Shop", "", rules)).toBeNull();
  });

  it("builds deterministic CSV external IDs", () => {
    const id1 = buildCsvExternalId(1, "2026-11-10", -12500, "Esselunga Milano", 0);
    const id2 = buildCsvExternalId(1, "2026-11-10", -12500, "Esselunga Milano", 0);
    const id3 = buildCsvExternalId(1, "2026-11-10", -12500, "Esselunga Milano", 1);
    expect(id1).toBe(id2);
    expect(id1).not.toBe(id3);
  });
});
