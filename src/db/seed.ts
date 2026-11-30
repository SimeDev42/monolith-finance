import {
  db,
  categories,
  categorizationRules,
  fxRates,
  appSettings,
} from "./index";
import { count } from "drizzle-orm";
import { DEFAULT_EUR_DKK_RATE } from "@/lib/finance/currency";

/**
 * Ensures baseline reference data (categories, auto-categorization rules, FX rate, and default currency)
 * exists on first run without inserting any mock accounts, transactions, or balances.
 */
export async function ensureSeeded() {
  const [{ value: catCount }] = await db.select({ value: count() }).from(categories);
  if (catCount > 0) return;
  await seedReferenceData();
}

export async function seedReferenceData() {
  const now = new Date().toISOString();

  await db
    .insert(fxRates)
    .values({ pair: "EUR_DKK", rate: DEFAULT_EUR_DKK_RATE, updatedAt: now })
    .onConflictDoNothing();

  await db
    .insert(appSettings)
    .values({ key: "display_currency", value: "DKK" })
    .onConflictDoNothing();

  const categorySeed = [
    { name: "Salary & Student Job", slug: "salary", type: "income" as const, color: "#10b981", icon: "briefcase", budgetGroup: "savings" as const },
    { name: "SU & Grants", slug: "su-grants", type: "income" as const, color: "#06b6d4", icon: "graduation-cap", budgetGroup: "savings" as const },
    { name: "Rent & Housing", slug: "rent", type: "expense" as const, color: "#6366f1", icon: "home", budgetGroup: "needs" as const },
    { name: "Groceries", slug: "groceries", type: "expense" as const, color: "#f59e0b", icon: "shopping-cart", budgetGroup: "needs" as const },
    { name: "Transport & Rejsekort", slug: "transport", type: "expense" as const, color: "#3b82f6", icon: "train", budgetGroup: "needs" as const },
    { name: "Utilities & Mobile", slug: "utilities", type: "expense" as const, color: "#8b5cf6", icon: "zap", budgetGroup: "needs" as const },
    { name: "Dining & Coffee", slug: "dining", type: "expense" as const, color: "#ec4899", icon: "coffee", budgetGroup: "wants" as const },
    { name: "Subscriptions", slug: "subscriptions", type: "expense" as const, color: "#f43f5e", icon: "repeat", budgetGroup: "wants" as const },
    { name: "Travel & Flights (IT/DK)", slug: "travel", type: "expense" as const, color: "#14b8a6", icon: "plane", budgetGroup: "wants" as const },
    { name: "Shopping & Gear", slug: "shopping", type: "expense" as const, color: "#a855f7", icon: "shopping-bag", budgetGroup: "wants" as const },
    { name: "Investments", slug: "investments", type: "expense" as const, color: "#22c55e", icon: "trending-up", budgetGroup: "savings" as const },
    { name: "Internal Transfer", slug: "transfer", type: "transfer" as const, color: "#64748b", icon: "arrow-left-right", budgetGroup: "savings" as const },
  ];

  const insertedCats = await db.insert(categories).values(categorySeed).returning();
  const catBySlug = Object.fromEntries(insertedCats.map((c) => [c.slug, c.id]));

  await db.insert(categorizationRules).values([
    { pattern: "netto|fotex|føtex|rema 1000|lidl|irma|coop|esselunga|conad", matchField: "both", categoryId: catBySlug["groceries"], priority: 10, isActive: true },
    { pattern: "rejsekort|dsb|metro|movia|trenitalia|ryanair|sas", matchField: "both", categoryId: catBySlug["transport"], priority: 20, isActive: true },
    { pattern: "spotify|netflix|icloud|chatgpt|openai|lebara|telia|3dk", matchField: "both", categoryId: catBySlug["subscriptions"], priority: 30, isActive: true },
    { pattern: "bolig|husleje|kollegie|rent", matchField: "both", categoryId: catBySlug["rent"], priority: 40, isActive: true },
    { pattern: "su-styrelsen|udbetaling danmark", matchField: "both", categoryId: catBySlug["su-grants"], priority: 5, isActive: true },
    { pattern: "løn|salary|payroll", matchField: "both", categoryId: catBySlug["salary"], priority: 5, isActive: true },
    { pattern: "espresso|lagkagehuset|cafe|bar|ristorante|pizzeria|wolt", matchField: "both", categoryId: catBySlug["dining"], priority: 50, isActive: true },
  ]);
}
