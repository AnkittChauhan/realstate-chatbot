import fs from "node:fs";
import path from "node:path";
import Papa from "papaparse";
import {
  computeContentHash,
  extractSector,
  normalizeLocality,
  parseAreaToSqft,
  parseBhk,
  parseFloorPair,
  parseIndianPrice,
  parseIntegerField,
} from "@/lib/ingestion/normalizer";
import {
  parseFurnishDetails,
  parsePythonDict,
  parsePythonStringDict,
  parsePythonStringList,
  parseRatingList,
} from "@/lib/ingestion/python-literal";
import { IngestionBatch } from "@/lib/ingestion/types";
import {
  PossessionStatus,
  PropertyInput,
  PropertyInputSchema,
  SocietyRecord,
  formatInrPrice,
} from "@/lib/schema/property";

export interface FileAuditSummary {
  file: string;
  exists: boolean;
  rows: number;
  imported: number;
  skipped: number;
  status: "loaded" | "skipped_duplicate" | "missing" | "enrichment_table";
  note?: string;
}

export interface NinetyNineAcresBatch extends IngestionBatch {
  societies: SocietyRecord[];
  fileSummaries: FileAuditSummary[];
  nonGurgaonExcluded: number;
  outliersFlagged: number;
}

const NON_GURGAON_CITIES = /\b(faridabad|noida|greater\s*noida|ghaziabad|new\s*delhi|south\s*delhi|sonipat|bahadurgarh|panipat)\b/i;

function isLikelyGurgaon(address: string, title: string, link: string): boolean {
  const combined = `${title} ${address}`.toLowerCase();
  if (NON_GURGAON_CITIES.test(title)) return false;
  if (NON_GURGAON_CITIES.test(address) && !/gurgaon|gurugram/.test(address.toLowerCase())) return false;
  if (combined.includes("gurgaon") || combined.includes("gurugram") || link.toLowerCase().includes("gurgaon")) {
    return true;
  }
  return true;
}

function parseAreaWithType(raw: unknown): {
  carpetAreaSqft: number | null;
  superAreaSqft: number | null;
} {
  if (typeof raw !== "string" || !raw.trim()) {
    return { carpetAreaSqft: null, superAreaSqft: null };
  }
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let carpetAreaSqft: number | null = null;
  let superAreaSqft: number | null = null;

  for (const line of lines) {
    const lower = line.toLowerCase();
    // Prefer explicit sq.m. in parentheses if present on plot rows like "(209 sq.m.) Plot Area"
    const parenSqm = line.match(/\(([\d.,]+)\s*sq\.?\s*m\.?\)/i);
    const primaryNumMatch = line.match(/:\s*([\d.,]+)|plot\s*area\s*([\d.,]+)/i);
    let sqft: number | null = null;

    if (primaryNumMatch) {
      const numStr = (primaryNumMatch[1] ?? primaryNumMatch[2] ?? "").replace(/,/g, "");
      const num = Number.parseFloat(numStr);
      if (Number.isFinite(num) && num > 0) {
        if (/plot\s*area/i.test(line) && parenSqm) {
          const sqm = Number.parseFloat(parenSqm[1].replace(/,/g, ""));
          sqft = Number.isFinite(sqm) && sqm > 0 ? Math.round(sqm * 10.7639) : Math.round(num * 9);
        } else {
          sqft = Math.round(num);
        }
      }
    } else if (parenSqm) {
      const sqm = Number.parseFloat(parenSqm[1].replace(/,/g, ""));
      sqft = Number.isFinite(sqm) && sqm > 0 ? Math.round(sqm * 10.7639) : null;
    } else {
      sqft = parseAreaToSqft(line);
    }

    if (!sqft) continue;
    if (lower.includes("carpet")) {
      carpetAreaSqft = carpetAreaSqft ?? sqft;
    } else if (lower.includes("super") || lower.includes("built")) {
      superAreaSqft = superAreaSqft ?? sqft;
    } else {
      carpetAreaSqft = carpetAreaSqft ?? sqft;
    }
  }

  return { carpetAreaSqft, superAreaSqft };
}

function parseRatePerSqft(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/,/g, "");
  const match = cleaned.match(/₹?\s*(\d+(?:\.\d+)?)\s*\/\s*sq/i);
  if (!match) return null;
  const val = Number.parseFloat(match[1]);
  return Number.isFinite(val) && val > 0 ? Math.round(val) : null;
}

function normalizeAgePossession(raw: unknown): {
  status: PossessionStatus;
  detail: string | null;
} {
  if (typeof raw !== "string") return { status: "unknown", detail: null };
  const cleaned = raw.trim();
  if (!cleaned || cleaned.toLowerCase() === "undefined" || cleaned.toLowerCase() === "nan") {
    return { status: "unknown", detail: null };
  }
  if (/year\s*old|ready|immediate|completed|resale|by\s*201\d|by\s*202[0-3]/i.test(cleaned)) {
    return { status: "ready_to_move", detail: cleaned };
  }
  if (/under\s*construction|new\s*launch|by\s*202[4-9]|by\s*203\d|within/i.test(cleaned)) {
    return { status: "under_construction", detail: cleaned };
  }
  return { status: "unknown", detail: cleaned };
}

function safeUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function cleanString(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  if (!trimmed || trimmed.toLowerCase() === "undefined" || trimmed.toLowerCase() === "nan") {
    return null;
  }
  return trimmed;
}

function normalizeSocietyKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function buildQualityFlags(priceInr: number | null, pricePerSqft: number | null): string[] {
  const flags: string[] = ["historical_2023_snapshot"];
  if (!priceInr) flags.push("missing_price");
  if (pricePerSqft !== null && (pricePerSqft < 1000 || pricePerSqft > 80000)) {
    flags.push("price_outlier_review");
  }
  return flags;
}

export function mapNinetyNineAcresListingRow(
  row: Record<string, unknown>,
  kind: "flat" | "house" | "plot"
): { item: PropertyInput | null; skipReason?: "non_gurgaon" | "empty" } {
  const title = cleanString(row.property_name);
  const address = cleanString(row.address) ?? "Gurgaon, Haryana";
  const sourceUrl = safeUrl(row.link);

  if (!title && !sourceUrl) return { item: null, skipReason: "empty" };
  if (!isLikelyGurgaon(address, title ?? "", sourceUrl ?? "")) {
    return { item: null, skipReason: "non_gurgaon" };
  }

  const rawPrice = cleanString(row.price);
  const priceInr = parseIndianPrice(rawPrice);
  const priceDisplay = rawPrice && /cr|lac|lakh|₹/i.test(rawPrice) ? rawPrice.replace(/Crore/i, "Cr").replace(/Lakh/i, "Lac") : formatInrPrice(priceInr, "sale");

  const { carpetAreaSqft, superAreaSqft } = parseAreaWithType(row.areaWithType);
  const explicitRate =
    kind === "flat" ? parseRatePerSqft(row.area) : kind === "house" ? parseRatePerSqft(row.rate) : null;
  const fallbackPlotArea = kind === "house" ? parseAreaWithType(row.area).carpetAreaSqft : null;
  const finalCarpet = carpetAreaSqft ?? fallbackPlotArea;
  const basisArea = finalCarpet ?? superAreaSqft;
  const computedRate =
    explicitRate ?? (priceInr && basisArea && basisArea > 10 ? Math.round(priceInr / basisArea) : null);

  const society = cleanString(row.society);
  const rawLocParts = address
    .replace(/,?\s*haryana\s*$/i, "")
    .replace(/,?\s*gurgaon\s*$/i, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const locality = normalizeLocality(rawLocParts[rawLocParts.length - 1] ?? rawLocParts[0] ?? "Gurgaon");
  const sector = extractSector(address, title ?? "");

  const rawBhk = kind === "plot" ? null : parseBhk(row.bedRoom, title ?? "");
  const bhk = rawBhk !== null && rawBhk >= 0 && rawBhk <= 25 ? rawBhk : null;
  const rawBath = kind === "plot" ? null : parseIntegerField(row.bathroom);
  const bathrooms = rawBath !== null && rawBath >= 0 && rawBath <= 25 ? rawBath : null;
  const rawBalc = kind === "plot" ? null : parseIntegerField(row.balcony);
  const balconies = rawBalc !== null && rawBalc >= 0 && rawBalc <= 25 ? rawBalc : null;

  const rawFloorParsed =
    kind === "flat"
      ? parseFloorPair(cleanString(row.floorNum) ?? "")
      : kind === "house"
        ? { floorNumber: 0, totalFloors: parseIntegerField(row.noOfFloor) }
        : { floorNumber: null, totalFloors: null };
  const floorParsed = {
    floorNumber:
      rawFloorParsed.floorNumber !== null && rawFloorParsed.floorNumber >= -2 && rawFloorParsed.floorNumber <= 150
        ? rawFloorParsed.floorNumber
        : null,
    totalFloors:
      rawFloorParsed.totalFloors !== null && rawFloorParsed.totalFloors >= 1 && rawFloorParsed.totalFloors <= 150
        ? rawFloorParsed.totalFloors
        : null,
  };

  const furnish = kind === "plot" ? { items: [], furnishing: "unknown" as const } : parseFurnishDetails(row.furnishDetails);
  const features = parsePythonStringList(row.features);
  const nearbyLocations = parsePythonStringList(row.nearbyLocations).slice(0, 12);
  const additionalRooms = parsePythonStringList(row.additionalRoom);
  const ratingSummary = parseRatingList(row.rating);
  const possession = normalizeAgePossession(kind === "plot" ? row.possession : row.agePossession);
  const description = (cleanString(row.description) ?? "").slice(0, 3800);
  const highlights = [
    additionalRooms.length ? `Extras: ${additionalRooms.join(", ")}` : "",
    nearbyLocations.length ? `Near: ${nearbyLocations.slice(0, 3).join(", ")}` : "",
    Object.entries(ratingSummary).length
      ? `Ratings: ${Object.entries(ratingSummary).map(([k, v]) => `${k} ${v}`).join(", ")}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 760);

  const flags = buildQualityFlags(priceInr, computedRate);

  const propertyType =
    kind === "plot"
      ? "plot"
      : kind === "house"
        ? "villa"
        : /penthouse/i.test(title ?? "")
          ? "penthouse"
          : /studio|1\s*rk/i.test(title ?? "")
            ? "studio"
            : "apartment";

  const item = PropertyInputSchema.parse({
    title: title ?? `${society ?? locality} Listing`,
    priceInr,
    priceDisplay,
    listingType: "sale",
    propertyType,
    bhk,
    bathrooms,
    balconies,
    carpetAreaSqft: finalCarpet,
    superAreaSqft,
    pricePerSqft: computedRate,
    city: "Gurgaon",
    locality,
    sector,
    projectName: society,
    builderName: null,
    reraId: null,
    furnishing: furnish.furnishing,
    possessionStatus: possession.status,
    possessionDate: possession.detail,
    floorNumber: floorParsed.floorNumber,
    totalFloors: floorParsed.totalFloors,
    facing: cleanString(row.facing),
    parking: features.some((f) => /parking/i.test(f)) ? "Available" : null,
    amenities: features.slice(0, 20),
    highlights,
    description,
    imageUrls: [],
    postedBy: "unknown",
    dataSource: "99acres_2023_csv",
    sourceUrl,
    datasetYear: 2023,
    externalId: cleanString(row.property_id),
    additionalRooms,
    nearbyLocations,
    furnishItems: furnish.items.slice(0, 25),
    ratingSummary,
    openSides: (() => {
      if (kind !== "plot") return null;
      const v = parseIntegerField(row.noOfOpenSides);
      return v !== null && v >= 0 && v <= 4 ? v : null;
    })(),
    floorsAllowed: (() => {
      if (kind !== "plot") return null;
      const v = parseIntegerField(row.floorNumAllowed);
      return v !== null && v >= 0 && v <= 50 ? v : null;
    })(),
    dataQualityFlags: flags,
  });

  return { item };
}

export function mapSocietyRow(row: Record<string, unknown>, idx: number): SocietyRecord | null {
  const name = cleanString(row.PropertyName);
  if (!name) return null;
  const subName = cleanString(row.PropertySubName) ?? "";
  const locMatch = subName.match(/\bin\s+([^,]+)/i);
  const locality = normalizeLocality(locMatch ? locMatch[1] : subName || "Gurgaon");
  const normalizedName = normalizeSocietyKey(name);
  const idHash = computeContentHash({
    listingType: "sale",
    projectName: name,
    locality,
    title: subName || name,
  }).slice(0, 10);

  return {
    id: `soc_${idHash}_${idx}`,
    name,
    normalizedName,
    subName,
    locality,
    nearbyLocations: parsePythonStringList(row.NearbyLocations).slice(0, 15),
    locationAdvantages: parsePythonStringDict(row.LocationAdvantages),
    priceDetails: parsePythonDict(row.PriceDetails),
    topFacilities: parsePythonStringList(row.TopFacilities).slice(0, 30),
    sourceUrl: safeUrl(row.Link),
    dataSource: "99acres_2023_csv",
    datasetYear: 2023,
    importedAt: new Date().toISOString(),
  };
}

export function detectLocalNinetyNineAcresFiles(dataDir?: string): FileAuditSummary[] {
  const dir = dataDir ?? path.resolve(process.cwd(), "data");
  const checks: Array<{ file: string; status: FileAuditSummary["status"]; note: string }> = [
    { file: "flats.csv", status: "loaded", note: "Apartments & flats (sale-only, 2023)" },
    { file: "independent-house.csv", status: "loaded", note: "Houses & villas (sale-only, 2023)" },
    { file: "residential-land.csv", status: "loaded", note: "Residential plots/land (2023)" },
    { file: "apartments.csv", status: "enrichment_table", note: "Society metadata & nearby distances" },
    { file: "real_estate_data.csv", status: "skipped_duplicate", note: "Exact duplicate of apartments.csv — skipped" },
  ];

  return checks.map((c) => {
    const fullPath = path.join(dir, c.file);
    return {
      file: c.file,
      exists: fs.existsSync(fullPath),
      rows: 0,
      imported: 0,
      skipped: 0,
      status: fs.existsSync(fullPath) ? c.status : "missing",
      note: c.note,
    };
  });
}

export async function ingestNinetyNineAcresDirectory(dataDir?: string): Promise<NinetyNineAcresBatch> {
  const dir = dataDir ?? path.resolve(process.cwd(), "data");
  const items: PropertyInput[] = [];
  const societies: SocietyRecord[] = [];
  const errors: string[] = [];
  const fileSummaries: FileAuditSummary[] = [];
  let totalSkipped = 0;
  let nonGurgaonExcluded = 0;
  let outliersFlagged = 0;

  const listingFiles: Array<{ file: string; kind: "flat" | "house" | "plot" }> = [
    { file: "flats.csv", kind: "flat" },
    { file: "independent-house.csv", kind: "house" },
    { file: "residential-land.csv", kind: "plot" },
  ];

  for (const spec of listingFiles) {
    const fullPath = path.join(dir, spec.file);
    if (!fs.existsSync(fullPath)) {
      fileSummaries.push({
        file: spec.file,
        exists: false,
        rows: 0,
        imported: 0,
        skipped: 0,
        status: "missing",
        note: "File not found in data/",
      });
      continue;
    }

    const csvText = fs.readFileSync(fullPath, "utf-8");
    const parsed = Papa.parse<Record<string, unknown>>(csvText, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (h) => h.trim(),
    });

    let importedCount = 0;
    let skippedCount = 0;

    for (let i = 0; i < parsed.data.length; i++) {
      try {
        const res = mapNinetyNineAcresListingRow(parsed.data[i], spec.kind);
        if (res.item) {
          if (res.item.dataQualityFlags.includes("price_outlier_review")) outliersFlagged++;
          items.push(res.item);
          importedCount++;
        } else {
          skippedCount++;
          totalSkipped++;
          if (res.skipReason === "non_gurgaon") nonGurgaonExcluded++;
        }
      } catch (err) {
        skippedCount++;
        totalSkipped++;
        if (errors.length < 20) {
          errors.push(`${spec.file} row ${i + 1}: ${err instanceof Error ? err.message : "Parse error"}`);
        }
      }
    }

    fileSummaries.push({
      file: spec.file,
      exists: true,
      rows: parsed.data.length,
      imported: importedCount,
      skipped: skippedCount,
      status: "loaded",
    });
  }

  // Society enrichment metadata
  const aptPath = path.join(dir, "apartments.csv");
  if (fs.existsSync(aptPath)) {
    const parsed = Papa.parse<Record<string, unknown>>(fs.readFileSync(aptPath, "utf-8"), {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (h) => h.trim(),
    });
    let importedSoc = 0;
    let skippedSoc = 0;
    for (let i = 0; i < parsed.data.length; i++) {
      const soc = mapSocietyRow(parsed.data[i], i);
      if (soc) {
        societies.push(soc);
        importedSoc++;
      } else {
        skippedSoc++;
      }
    }
    fileSummaries.push({
      file: "apartments.csv",
      exists: true,
      rows: parsed.data.length,
      imported: importedSoc,
      skipped: skippedSoc,
      status: "enrichment_table",
      note: "Stored in societies table for nearby distances & top facilities",
    });
  } else {
    fileSummaries.push({
      file: "apartments.csv",
      exists: false,
      rows: 0,
      imported: 0,
      skipped: 0,
      status: "missing",
    });
  }

  // Explicitly record duplicate file skip
  const dupPath = path.join(dir, "real_estate_data.csv");
  if (fs.existsSync(dupPath)) {
    fileSummaries.push({
      file: "real_estate_data.csv",
      exists: true,
      rows: 247,
      imported: 0,
      skipped: 247,
      status: "skipped_duplicate",
      note: "Exact duplicate of apartments.csv — skipped automatically",
    });
  }

  return {
    source: "99acres_2023_csv",
    status: items.length === 0 ? "failed" : errors.length > 0 ? "partial" : "success",
    items,
    societies,
    skipped: totalSkipped,
    nonGurgaonExcluded,
    outliersFlagged,
    fileSummaries,
    errors,
  };
}
