import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ensureSeeded } from "@/db/seed";
import { SUPPORTED_CURRENCIES } from "@/lib/finance/currency";
import {
  chatWithFinanceAssistant,
  streamChatWithFinanceAssistant,
} from "@/lib/intelligence/ollama";

const chatSchema = z.object({
  messages: z.array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string().min(1),
    })
  ),
  displayCurrency: z.enum(SUPPORTED_CURRENCIES).default("EUR"),
  stream: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  await ensureSeeded();
  const body = await request.json().catch(() => null);
  const parsed = chatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid chat request" }, { status: 400 });
  }

  if (parsed.data.stream) {
    const result = await streamChatWithFinanceAssistant(
      parsed.data.messages,
      parsed.data.displayCurrency,
      request.signal
    );
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, model: result.model, available: false },
        { status: 502 }
      );
    }
    return new Response(result.stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store, private",
        "X-AI-Model": result.model,
      },
    });
  }

  const res = await chatWithFinanceAssistant(parsed.data.messages, parsed.data.displayCurrency);
  return NextResponse.json(res);
}
