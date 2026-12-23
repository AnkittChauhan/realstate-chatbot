import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db/sqlite";
import { BuyerProfileSchema } from "@/lib/schema/property";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const db = getDb();
  return NextResponse.json({ profile: db.getBuyerProfile() });
}

export async function PUT(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = BuyerProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid buyer profile.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const db = getDb();
  const profile = db.saveBuyerProfile({ ...parsed.data, id: "default" });
  return NextResponse.json({ profile });
}
