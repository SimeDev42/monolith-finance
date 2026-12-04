import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, appSettings } from "@/db";
import { listOllamaModels, normalizeOllamaUrl } from "@/lib/intelligence/ollama";

export async function GET() {
  const status = await listOllamaModels();
  return NextResponse.json(status);
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    model?: unknown;
    url?: unknown;
    resetUrl?: unknown;
  } | null;

  const model = typeof body?.model === "string" ? body.model.trim() : "";
  const resetUrl = body?.resetUrl === true;
  const hasUrl = typeof body?.url === "string";

  if (!model && !resetUrl && !hasUrl) {
    return NextResponse.json(
      { error: "Provide a model name, server URL, or resetUrl flag" },
      { status: 400 }
    );
  }

  if (resetUrl) {
    await db.delete(appSettings).where(eq(appSettings.key, "ollama_url"));
  } else if (hasUrl) {
    const normalized = normalizeOllamaUrl(body.url as string);
    if (!normalized) {
      return NextResponse.json(
        { error: "Enter a valid http:// or https:// server URL (e.g. http://192.168.1.50:11434)" },
        { status: 400 }
      );
    }
    await db
      .insert(appSettings)
      .values({ key: "ollama_url", value: normalized })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: normalized } });
  }

  if (model) {
    await db
      .insert(appSettings)
      .values({ key: "ollama_model", value: model })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: model } });
  }

  const status = await listOllamaModels();
  return NextResponse.json({ ok: true, ...status });
}
