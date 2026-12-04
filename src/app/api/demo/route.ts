import { NextResponse } from "next/server";
import { seedDemoWorkspace } from "@/db/seed-demo";

export async function POST() {
  const result = await seedDemoWorkspace({ force: false });
  if (!result.seeded) {
    return NextResponse.json(
      { error: result.reason || "Workspace already contains accounts." },
      { status: 409 }
    );
  }
  return NextResponse.json(result, { status: 201 });
}
