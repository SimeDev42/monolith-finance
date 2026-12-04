"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Plus, Check, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface CategoryRow {
  id: number;
  name: string;
  slug: string;
  type: "income" | "expense" | "transfer";
  color: string;
  budgetGroup: "needs" | "wants" | "savings";
}

export default function CategoriesPage() {
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<CategoryRow["type"]>("expense");
  const [newGroup, setNewGroup] = useState<CategoryRow["budgetGroup"]>("wants");
  const [newColor, setNewColor] = useState("#10b981");
  const [savedId, setSavedId] = useState<number | null>(null);
  const [confirmDeleteCat, setConfirmDeleteCat] = useState<CategoryRow | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/categories");
    if (res.ok) {
      const data = await res.json();
      setCategories(data.categories || []);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName.trim(),
        type: newType,
        budgetGroup: newGroup,
        color: newColor,
      }),
    });
    if (res.ok) {
      setNewName("");
      load();
    }
  }

  async function handleSave(cat: CategoryRow) {
    const res = await fetch("/api/categories", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: cat.id,
        name: cat.name,
        type: cat.type,
        budgetGroup: cat.budgetGroup,
        color: cat.color,
      }),
    });
    if (res.ok) {
      setSavedId(cat.id);
      setTimeout(() => setSavedId(null), 1500);
      load();
    }
  }

  async function handleDelete(id: number) {
    await fetch(`/api/categories?id=${id}`, { method: "DELETE" });
    load();
  }

  return (
    <AppShell
      title="Categories"
      subtitle="Customize spending, income, and 50/30/20 budget group categories"
    >
      <div className="space-y-6">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Add Category</CardTitle>
            <CardDescription className="text-xs">
              New categories are immediately available in Transactions, Budgets, and the AI Categorizer.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="flex flex-wrap items-center gap-3">
              <input
                type="color"
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
                className="h-9 w-10 rounded-md border border-input bg-background p-1 cursor-pointer"
                title="Pick color"
              />
              <Input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Category name (e.g. Textbooks, Gym, Freelance)"
                className="flex-1 min-w-[200px]"
              />
              <NativeSelect
                value={newType}
                onChange={(e) => setNewType(e.target.value as CategoryRow["type"])}
                className="w-auto"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="transfer">Transfer</option>
              </NativeSelect>
              <NativeSelect
                value={newGroup}
                onChange={(e) => setNewGroup(e.target.value as CategoryRow["budgetGroup"])}
                className="w-auto"
              >
                <option value="needs">Needs (50%)</option>
                <option value="wants">Wants (30%)</option>
                <option value="savings">Savings (20%)</option>
              </NativeSelect>
              <Button
                type="submit"
                className="font-semibold gap-1.5"
              >
                <Plus className="h-4 w-4" />
                Add Category
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14">Color</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>50/30/20 Group</TableHead>
                <TableHead>Slug</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-xs text-muted-foreground">
                    No categories yet. Add your first income or expense category above.
                  </TableCell>
                </TableRow>
              ) : (
                categories.map((cat) => (
                <TableRow key={cat.id}>
                  <TableCell>
                    <input
                      type="color"
                      value={cat.color}
                      onChange={(e) =>
                        setCategories((prev) =>
                          prev.map((c) => (c.id === cat.id ? { ...c, color: e.target.value } : c))
                        )
                      }
                      className="h-8 w-8 rounded border border-input bg-background p-0.5 cursor-pointer"
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      value={cat.name}
                      onChange={(e) =>
                        setCategories((prev) =>
                          prev.map((c) => (c.id === cat.id ? { ...c, name: e.target.value } : c))
                        )
                      }
                      className="h-8 max-w-[240px] text-xs"
                    />
                  </TableCell>
                  <TableCell>
                    <NativeSelect
                      value={cat.type}
                      onChange={(e) =>
                        setCategories((prev) =>
                          prev.map((c) =>
                            c.id === cat.id ? { ...c, type: e.target.value as CategoryRow["type"] } : c
                          )
                        )
                      }
                      className="h-8 w-auto px-2 text-xs"
                    >
                      <option value="expense">Expense</option>
                      <option value="income">Income</option>
                      <option value="transfer">Transfer</option>
                    </NativeSelect>
                  </TableCell>
                  <TableCell>
                    <NativeSelect
                      value={cat.budgetGroup}
                      onChange={(e) =>
                        setCategories((prev) =>
                          prev.map((c) =>
                            c.id === cat.id
                              ? { ...c, budgetGroup: e.target.value as CategoryRow["budgetGroup"] }
                              : c
                          )
                        )
                      }
                      className="h-8 w-auto px-2 text-xs"
                    >
                      <option value="needs">Needs</option>
                      <option value="wants">Wants</option>
                      <option value="savings">Savings</option>
                    </NativeSelect>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {cat.slug}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleSave(cat)}
                        className="h-8 gap-1 text-xs text-emerald-600 dark:text-emerald-400"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {savedId === cat.id ? "Saved" : "Save"}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setConfirmDeleteCat(cat)}
                        className="h-8 w-8 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                        title="Delete category"
                        aria-label={`Delete category ${cat.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmDeleteCat !== null}
        onOpenChange={(open) => !open && setConfirmDeleteCat(null)}
        title="Delete Category?"
        description={
          confirmDeleteCat
            ? `Delete category "${confirmDeleteCat.name}"? Existing transactions in this category will become uncategorized.`
            : ""
        }
        confirmLabel="Delete Category"
        onConfirm={async () => {
          if (confirmDeleteCat) {
            await handleDelete(confirmDeleteCat.id);
          }
        }}
      />
    </AppShell>
  );
}
