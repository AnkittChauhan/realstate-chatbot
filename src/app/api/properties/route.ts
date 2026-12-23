import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db/sqlite";
import {
  DataSource,
  Furnishing,
  ListingType,
  PossessionStatus,
  PropertyType,
} from "@/lib/schema/property";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parsePositiveInt(val: string | null): number | undefined {
  if (!val) return undefined;
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const db = getDb();

  const listingType = sp.get("listingType");
  const propertyType = sp.get("propertyType");
  const furnishing = sp.get("furnishing");
  const possessionStatus = sp.get("possessionStatus");
  const dataSource = sp.get("dataSource");
  const locality = sp.get("locality");
  const q = sp.get("q");

  let items = db.listProperties({
    listingType: listingType === "sale" || listingType === "rent" ? (listingType as ListingType) : undefined,
    propertyTypes: propertyType ? [propertyType as PropertyType] : undefined,
    minPriceInr: parsePositiveInt(sp.get("minPrice")),
    maxPriceInr: parsePositiveInt(sp.get("maxPrice")),
    minBhk: parsePositiveInt(sp.get("minBhk")),
    maxBhk: parsePositiveInt(sp.get("maxBhk")),
    localities: locality ? locality.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
    furnishing: furnishing ? (furnishing as Furnishing) : undefined,
    possessionStatus: possessionStatus ? (possessionStatus as PossessionStatus) : undefined,
    minAreaSqft: parsePositiveInt(sp.get("minArea")),
    dataSource: dataSource ? (dataSource as DataSource) : undefined,
    limit: parsePositiveInt(sp.get("limit")) ?? 50,
    offset: parsePositiveInt(sp.get("offset")) ?? 0,
  });

  if (q && q.trim().length >= 2) {
    const ftsIds = new Set(db.searchFts(q, 100).map((r) => r.id));
    items = items.filter((p) => ftsIds.has(p.id));
  }

  return NextResponse.json({
    properties: items,
    stats: db.getDatasetStats(),
  });
}
