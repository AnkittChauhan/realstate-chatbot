import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db/sqlite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SaveSchema = z.object({
  propertyId: z.string().min(1),
  note: z.string().max(400).optional(),
});

export async function GET() {
  const db = getDb();
  return NextResponse.json({
    savedIds: db.listSavedPropertyIds(),
    properties: db.listSavedProperties(),
  });
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = SaveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid propertyId." }, { status: 400 });
  }
  const db = getDb();
  if (!db.getPropertyById(parsed.data.propertyId)) {
    return NextResponse.json({ error: "Property not found." }, { status: 404 });
  }
  db.saveProperty(parsed.data.propertyId, parsed.data.note ?? "");
  return NextResponse.json({ savedIds: db.listSavedPropertyIds() });
}

export async function DELETE(req: NextRequest) {
  const propertyId = req.nextUrl.searchParams.get("propertyId");
  if (!propertyId) {
    return NextResponse.json({ error: "propertyId query param is required." }, { status: 400 });
  }
  const db = getDb();
  db.unsaveProperty(propertyId);
  return NextResponse.json({ savedIds: db.listSavedPropertyIds() });
}
