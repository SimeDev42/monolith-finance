import { NextResponse, type NextRequest } from "next/server";
import { db, appSettings } from "@/db";
import { listOllamaModels } from "@/lib/intelligence/ollama";

export async function GET() {
  const status = await listOllamaModels();
  return NextResponse.json(status);
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const model = typeof body?.model === "string" ? body.model.trim() : "";
  if (!model) {
    return NextResponse.json({ error: "Model name required" }, { status: 400 });
  }
  await db
    .insert(appSettings)
    .values({ key: "ollama_model", value: model })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: model } });

  return NextResponse.json({ ok: true, model });
}
