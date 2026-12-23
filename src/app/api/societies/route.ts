import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db/sqlite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q") ?? "";
  const limitParam = Number.parseInt(req.nextUrl.searchParams.get("limit") ?? "12", 10);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 50) : 12;
  const db = getDb();
  const societies = db.findSocieties(q, limit);
  return NextResponse.json({ societies });
}
