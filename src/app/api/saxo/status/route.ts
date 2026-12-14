import { NextResponse } from "next/server";
import { disconnectSaxo, getSaxoPublicStatus } from "@/lib/saxo/sync";

export async function GET() {
  const status = await getSaxoPublicStatus();
  return NextResponse.json(status);
}

export async function DELETE() {
  await disconnectSaxo();
  const status = await getSaxoPublicStatus();
  return NextResponse.json(status);
}
