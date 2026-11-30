import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ensureSeeded } from "@/db/seed";
import { chatWithFinanceAssistant } from "@/lib/intelligence/ollama";

const chatSchema = z.object({
  messages: z.array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string().min(1),
    })
  ),
  displayCurrency: z.enum(["EUR", "DKK"]).default("DKK"),
});

export async function POST(request: NextRequest) {
  await ensureSeeded();
  const body = await request.json().catch(() => null);
  const parsed = chatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid chat request" }, { status: 400 });
  }

  const res = await chatWithFinanceAssistant(parsed.data.messages, parsed.data.displayCurrency);
  return NextResponse.json(res);
}
