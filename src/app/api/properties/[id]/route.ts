import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db/sqlite";
import { getLocalityStats } from "@/lib/ai/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const db = getDb();
  const property = db.getPropertyById(id);
  if (!property) {
    return NextResponse.json({ error: "Property not found." }, { status: 404 });
  }
  const localityStats = getLocalityStats(db, property.locality, property.listingType);
  return NextResponse.json({
    property,
    localityStats: localityStats.localities[0] ?? null,
  });
}
