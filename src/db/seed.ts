import {
  db,
  sqlite,
  categories,
  categorizationRules,
  fxRates,
  appSettings,
} from "./index";
import { count } from "drizzle-orm";
import { DEFAULT_FX_RATES, SUPPORTED_CURRENCIES } from "@/lib/finance/currency";

/**
 * Ensures baseline reference data (categories, auto-categorization rules, FX rates, and default currencies)
 * exists on first run without inserting any mock accounts, transactions, or balances.
 */
export async function ensureSeeded() {
  const [{ value: catCount }] = await db.select({ value: count() }).from(categories);
  if (catCount > 0) return;
  await seedReferenceData();
}

export async function seedReferenceData() {
  const now = new Date().toISOString();

  sqlite.transaction(() => {
    const [{ value: existingCats }] = db.select({ value: count() }).from(categories).all();

    const fxRows = SUPPORTED_CURRENCIES.filter((c) => c !== "EUR").map((c) => ({
      pair: `EUR_${c}`,
      rate: DEFAULT_FX_RATES[c],
      updatedAt: now,
    }));

    db.insert(fxRates).values(fxRows).onConflictDoNothing().run();

    db.insert(appSettings)
      .values([
        { key: "display_currency", value: "EUR" },
        { key: "secondary_currency", value: "USD" },
      ])
      .onConflictDoNothing()
      .run();

    if (existingCats > 0) return;

    const categorySeed = [
      { name: "Salary & Work", slug: "salary", type: "income" as const, color: "#10b981", icon: "briefcase", budgetGroup: "savings" as const },
      { name: "Grants & Benefits", slug: "su-grants", type: "income" as const, color: "#06b6d4", icon: "graduation-cap", budgetGroup: "savings" as const },
      { name: "Rent & Housing", slug: "rent", type: "expense" as const, color: "#6366f1", icon: "home", budgetGroup: "needs" as const },
      { name: "Groceries", slug: "groceries", type: "expense" as const, color: "#f59e0b", icon: "shopping-cart", budgetGroup: "needs" as const },
      { name: "Transport & Transit", slug: "transport", type: "expense" as const, color: "#3b82f6", icon: "train", budgetGroup: "needs" as const },
      { name: "Utilities & Mobile", slug: "utilities", type: "expense" as const, color: "#8b5cf6", icon: "zap", budgetGroup: "needs" as const },
      { name: "Dining & Coffee", slug: "dining", type: "expense" as const, color: "#ec4899", icon: "coffee", budgetGroup: "wants" as const },
      { name: "Subscriptions", slug: "subscriptions", type: "expense" as const, color: "#f43f5e", icon: "repeat", budgetGroup: "wants" as const },
      { name: "Travel & Flights", slug: "travel", type: "expense" as const, color: "#14b8a6", icon: "plane", budgetGroup: "wants" as const },
      { name: "Shopping & Gear", slug: "shopping", type: "expense" as const, color: "#a855f7", icon: "shopping-bag", budgetGroup: "wants" as const },
      { name: "Investments", slug: "investments", type: "expense" as const, color: "#22c55e", icon: "trending-up", budgetGroup: "savings" as const },
      { name: "Internal Transfer", slug: "transfer", type: "transfer" as const, color: "#64748b", icon: "arrow-left-right", budgetGroup: "savings" as const },
    ];

    db.insert(categories).values(categorySeed).onConflictDoNothing().run();
    const allCats = db.select().from(categories).all();
    const catBySlug = Object.fromEntries(allCats.map((c) => [c.slug, c.id]));

    const [{ value: ruleCount }] = db.select({ value: count() }).from(categorizationRules).all();
    if (ruleCount > 0) return;

    const rules = [
      { pattern: "whole foods|trader joe|aldi|lidl|coop|carrefour|esselunga|netto|rema 1000|tesco", matchField: "both" as const, categoryId: catBySlug["groceries"], priority: 10, isActive: true },
      { pattern: "uber|lyft|metro|rail|train|trenitalia|deutsche bahn|rejsekort|dsb|ryanair|easyjet", matchField: "both" as const, categoryId: catBySlug["transport"], priority: 20, isActive: true },
      { pattern: "spotify|netflix|icloud|chatgpt|openai|github|youtube", matchField: "both" as const, categoryId: catBySlug["subscriptions"], priority: 30, isActive: true },
      { pattern: "rent|landlord|housing|apartment|husleje|affitto", matchField: "both" as const, categoryId: catBySlug["rent"], priority: 40, isActive: true },
      { pattern: "grant|stipend|scholarship|benefit|su-styrelsen|udbetaling", matchField: "both" as const, categoryId: catBySlug["su-grants"], priority: 5, isActive: true },
      { pattern: "salary|payroll|direct deposit|løn|stipendio", matchField: "both" as const, categoryId: catBySlug["salary"], priority: 5, isActive: true },
      { pattern: "coffee|cafe|espresso|bakery|restaurant|bistro|pizzeria|wolt|deliveroo", matchField: "both" as const, categoryId: catBySlug["dining"], priority: 50, isActive: true },
    ].filter((r) => Boolean(r.categoryId));

    if (rules.length > 0) {
      db.insert(categorizationRules).values(rules).run();
    }
  })();
}
