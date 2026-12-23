import { createHash } from "node:crypto";
import {
  DataSource,
  Furnishing,
  ListingType,
  PossessionStatus,
  PostedBy,
  PropertyInput,
  PropertyInputSchema,
  PropertyType,
  formatInrPrice,
} from "@/lib/schema/property";

/**
 * Parses Indian real-estate price strings into integer INR.
 * Examples: "₹2.45 Cr", "85 Lac", "1.2 L/mo", "₹65,000 / month", "4500000"
 */
export function parseIndianPrice(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw !== "string") return null;

  const cleaned = raw
    .toLowerCase()
    .replace(/,/g, "")
    .replace(/₹|rs\.?|inr/gi, " ")
    .replace(/\/\s*(mo|month|pm|per month)|onwards|approx|negotiable/gi, " ")
    .trim();

  if (!cleaned || /call\s+for\s+price|on\s+request|n\/?a|-/.test(cleaned) && !/\d/.test(cleaned)) {
    return null;
  }

  // Handle crore / cr
  const crMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*(?:crores?|crs?|cr)\b/);
  if (crMatch) {
    const val = Number.parseFloat(crMatch[1]);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 10000000) : null;
  }

  // Handle lakh / lac / l
  const lacMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*(?:lakhs?|lacs?|l)\b/);
  if (lacMatch) {
    const val = Number.parseFloat(lacMatch[1]);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 100000) : null;
  }

  // Handle thousand / k
  const kMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*k\b/);
  if (kMatch) {
    const val = Number.parseFloat(kMatch[1]);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 1000) : null;
  }

  // Fallback raw number
  const numMatch = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;
  const val = Number.parseFloat(numMatch[1]);
  return Number.isFinite(val) && val > 0 ? Math.round(val) : null;
}

/**
 * Converts Indian real-estate area units into square feet.
 * Handles: sqft, sq ft, sqyrd / sq yard / gaj (x9), sqm (x10.7639), acre (x43560).
 */
export function parseAreaToSqft(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw !== "string") return null;

  const cleaned = raw.toLowerCase().replace(/,/g, "").trim();
  const numMatch = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;
  const value = Number.parseFloat(numMatch[1]);
  if (!Number.isFinite(value) || value <= 0) return null;

  if (/acres?/.test(cleaned)) return Math.round(value * 43560);
  if (/sq\.?\s*(?:yrd|yd|yard)s?|gaj/.test(cleaned)) return Math.round(value * 9);
  if (/sq\.?\s*m(?:eters?|tr)?s?\b/.test(cleaned)) return Math.round(value * 10.7639);
  return Math.round(value);
}

export function parseBhk(raw: unknown, titleFallback = ""): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= 20) {
    return Math.round(raw);
  }
  const source = `${typeof raw === "string" ? raw : ""} ${titleFallback}`.toLowerCase();
  if (/\bstudio\b|\b1\s*rk\b/.test(source)) return 1;
  const match = source.match(/(\d+)\s*(?:bhk|bed(?:room)?s?|br)\b/);
  if (match) {
    const val = Number.parseInt(match[1], 10);
    return val >= 1 && val <= 20 ? val : null;
  }
  return null;
}

export function parseIntegerField(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw !== "string") return null;
  const lower = raw.toLowerCase().trim();
  if (lower === "ground" || lower === "g" || lower === "gf") return 0;
  const match = lower.match(/-?\d+/);
  if (!match) return null;
  const parsed = Number.parseInt(match[0], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseFloorPair(raw: unknown): { floorNumber: number | null; totalFloors: number | null } {
  if (typeof raw !== "string") {
    return { floorNumber: parseIntegerField(raw), totalFloors: null };
  }
  const cleaned = raw.replace(/\u00a0/g, " ").toLowerCase().trim();
  const outOfMatch = cleaned.match(/(ground|basement|lower\s*ground|\d+)(?:st|nd|rd|th)?\s*(?:out\s*of|of|\/)\s*(\d+)/);
  if (outOfMatch) {
    const token = outOfMatch[1].replace(/\s+/g, " ");
    const f =
      token === "ground"
        ? 0
        : token === "basement" || token === "lower ground"
          ? -1
          : Number.parseInt(token, 10);
    const t = Number.parseInt(outOfMatch[2], 10);
    return {
      floorNumber: Number.isFinite(f) ? f : null,
      totalFloors: Number.isFinite(t) && t > 0 ? t : null,
    };
  }
  return { floorNumber: parseIntegerField(cleaned), totalFloors: null };
}

const LOCALITY_ALIASES: Array<[RegExp, string]> = [
  [/\bdlf\s*ph(?:ase)?\.?\s*(\d)/i, "DLF Phase $1"],
  [/\bgcr\b/i, "Golf Course Road"],
  [/\bgolf\s*course\s*ext(?:n|ension)?(?:\s*road|\s*rd)?\b/i, "Golf Course Extension Road"],
  [/\bgolf\s*course\s*(?:road|rd)\b/i, "Golf Course Road"],
  [/\bdwarka\s*expy\b|\bdwarka\s*exp(?:ressway)?\b/i, "Dwarka Expressway"],
  [/\bsohna\s*(?:rd|road)\b/i, "Sohna Road"],
  [/\bmg\s*(?:rd|road)\b/i, "MG Road"],
  [/\bsushant\s*lok\s*(\d|i+)\b/i, "Sushant Lok $1"],
  [/\bsec(?:tor)?\.?\s*-?\s*(\d+[a-z]?)\b/i, "Sector $1"],
];

export function normalizeLocality(raw: string): string {
  let out = raw.trim().replace(/\s+/g, " ");
  out = out.replace(/,?\s*(?:gurgaon|gurugram|haryana)\s*$/i, "").trim();
  for (const [pattern, replacement] of LOCALITY_ALIASES) {
    if (pattern.test(out)) {
      out = out.replace(pattern, replacement);
    }
  }
  return out || "Gurgaon";
}

export function extractSector(locality: string, title = ""): string | null {
  const combined = `${locality} ${title}`;
  const sectorMatch = combined.match(/\bsector\s*-?\s*(\d+[a-z]?)\b/i);
  if (sectorMatch) return `Sector ${sectorMatch[1].toUpperCase()}`;
  const dlfMatch = combined.match(/\bdlf\s*phase\s*(\d)\b/i);
  if (dlfMatch) return `DLF Phase ${dlfMatch[1]}`;
  return null;
}

export function normalizeListingType(raw: unknown, priceRaw?: unknown): ListingType {
  const text = `${String(raw ?? "")} ${String(priceRaw ?? "")}`.toLowerCase();
  if (/rent|lease|\/mo|per\s*month|monthly/.test(text)) return "rent";
  return "sale";
}

export function normalizePropertyType(raw: unknown, title = ""): PropertyType {
  const text = `${String(raw ?? "")} ${title}`.toLowerCase();
  if (/penthouse/.test(text)) return "penthouse";
  if (/villa|kothi|independent\s*house|bungalow/.test(text)) return "villa";
  if (/builder\s*floor|independent\s*floor/.test(text)) return "builder_floor";
  if (/plot|land/.test(text)) return "plot";
  if (/studio|1\s*rk/.test(text)) return "studio";
  return "apartment";
}

export function normalizeFurnishing(raw: unknown): Furnishing {
  const text = String(raw ?? "").toLowerCase();
  if (/unfurnish/.test(text)) return "unfurnished";
  if (/semi[\s-]*furnish/.test(text)) return "semi_furnished";
  if (/fully?[\s-]*furnish|\bfurnished\b/.test(text)) return "fully_furnished";
  return "unknown";
}

export function normalizePossession(raw: unknown): PossessionStatus {
  const text = String(raw ?? "").toLowerCase();
  if (/ready|immediate|completed|resale/.test(text)) return "ready_to_move";
  if (/under\s*construction|new\s*launch|poss(?:ession)?\s*by|\b202[6-9]\b|\b203\d\b/.test(text)) {
    return "under_construction";
  }
  return "unknown";
}

export function normalizePostedBy(raw: unknown): PostedBy {
  const text = String(raw ?? "").toLowerCase();
  if (/owner/.test(text)) return "owner";
  if (/builder|developer/.test(text)) return "builder";
  if (/dealer|agent|broker/.test(text)) return "dealer";
  return "unknown";
}

export function parseListField(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof raw !== "string") return [];
  return raw
    .split(/[,;|•]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Generates a deterministic deduplication hash so repeated imports update
 * existing rows instead of inserting duplicates.
 */
export function computeContentHash(input: {
  listingType: ListingType;
  projectName?: string | null;
  locality: string;
  bhk?: number | null;
  carpetAreaSqft?: number | null;
  superAreaSqft?: number | null;
  priceInr?: number | null;
  sourceUrl?: string | null;
  title: string;
}): string {
  const area = input.carpetAreaSqft ?? input.superAreaSqft ?? 0;
  // Bucket area to nearest 50 sqft and price to nearest 2% band for repost dedupe
  const areaBucket = area > 0 ? Math.round(area / 50) * 50 : 0;
  const price = input.priceInr ?? 0;
  const priceBucket = price > 0 ? Math.round(Math.log(price) * 50) : 0;
  const anchor = (input.projectName || input.title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 60);
  const locality = input.locality.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const payload = [
    input.listingType,
    locality,
    anchor,
    input.bhk ?? "x",
    areaBucket,
    priceBucket,
    input.sourceUrl ?? "",
  ].join("|");
  return createHash("sha256").update(payload).digest("hex").slice(0, 24);
}

export type ColumnMapping = Partial<{
  title: string;
  price: string;
  listingType: string;
  propertyType: string;
  bhk: string;
  bathrooms: string;
  balconies: string;
  carpetArea: string;
  superArea: string;
  locality: string;
  sector: string;
  projectName: string;
  builderName: string;
  reraId: string;
  furnishing: string;
  possessionStatus: string;
  possessionDate: string;
  floor: string;
  totalFloors: string;
  facing: string;
  parking: string;
  amenities: string;
  highlights: string;
  description: string;
  imageUrls: string;
  postedBy: string;
  sourceUrl: string;
}>;

const DEFAULT_HEADER_CANDIDATES: Record<keyof ColumnMapping, string[]> = {
  title: ["title", "property_title", "name", "heading", "listing_title"],
  price: ["price", "price_inr", "priceInr", "amount", "rent", "cost", "total_price"],
  listingType: ["listing_type", "listingType", "transaction", "transaction_type", "purpose", "for"],
  propertyType: ["property_type", "propertyType", "type", "category"],
  bhk: ["bhk", "bedrooms", "beds", "configuration", "config"],
  bathrooms: ["bathrooms", "baths", "bath"],
  balconies: ["balconies", "balcony"],
  carpetArea: ["carpet_area", "carpetAreaSqft", "carpet_area_sqft", "carpet", "area"],
  superArea: ["super_area", "superAreaSqft", "super_area_sqft", "built_up_area", "builtup_area"],
  locality: ["locality", "location", "address", "area_name", "neighborhood", "neighbourhood"],
  sector: ["sector", "sub_locality", "zone"],
  projectName: ["project_name", "projectName", "society", "society_name", "project", "building"],
  builderName: ["builder_name", "builderName", "builder", "developer"],
  reraId: ["rera_id", "reraId", "rera"],
  furnishing: ["furnishing", "furnished", "furnish_status"],
  possessionStatus: ["possession_status", "possessionStatus", "status", "availability", "possession"],
  possessionDate: ["possession_date", "possessionDate", "available_from"],
  floor: ["floor", "floor_number", "floorNumber", "floor_info"],
  totalFloors: ["total_floors", "totalFloors"],
  facing: ["facing", "direction"],
  parking: ["parking", "car_parking"],
  amenities: ["amenities", "features"],
  highlights: ["highlights", "summary", "usp"],
  description: ["description", "desc", "details", "about"],
  imageUrls: ["image_urls", "imageUrls", "images", "image", "photo", "photos"],
  postedBy: ["posted_by", "postedBy", "owner_type", "seller_type"],
  sourceUrl: ["source_url", "sourceUrl", "url", "link", "listing_url"],
};

function pickField(
  row: Record<string, unknown>,
  key: keyof ColumnMapping,
  customMapping?: ColumnMapping
): unknown {
  const customCol = customMapping?.[key];
  if (customCol && customCol in row) return row[customCol];

  const candidates = DEFAULT_HEADER_CANDIDATES[key];
  const lowerMap = new Map<string, string>();
  for (const existingKey of Object.keys(row)) {
    lowerMap.set(existingKey.toLowerCase().trim(), existingKey);
  }
  for (const candidate of candidates) {
    if (candidate in row) return row[candidate];
    const matchedKey = lowerMap.get(candidate.toLowerCase());
    if (matchedKey) return row[matchedKey];
  }
  return undefined;
}

export function normalizeRawRow(
  row: Record<string, unknown>,
  options: {
    dataSource: DataSource;
    defaultListingType?: ListingType;
    customMapping?: ColumnMapping;
  }
): PropertyInput {
  const rawTitle = String(pickField(row, "title", options.customMapping) ?? "").trim();
  const rawPrice = pickField(row, "price", options.customMapping);
  const rawListingType = pickField(row, "listingType", options.customMapping);
  const listingType = rawListingType
    ? normalizeListingType(rawListingType, rawPrice)
    : options.defaultListingType ?? normalizeListingType("", rawPrice);

  const priceInr = parseIndianPrice(rawPrice);
  const priceDisplay =
    typeof rawPrice === "string" && rawPrice.trim() && /₹|cr|lac|lakh/i.test(rawPrice)
      ? rawPrice.trim()
      : formatInrPrice(priceInr, listingType);

  const carpetAreaSqft = parseAreaToSqft(pickField(row, "carpetArea", options.customMapping));
  const superAreaSqft = parseAreaToSqft(pickField(row, "superArea", options.customMapping));
  const basisArea = carpetAreaSqft ?? superAreaSqft;
  const pricePerSqft =
    priceInr && basisArea && listingType === "sale"
      ? Math.round(priceInr / basisArea)
      : null;

  const rawLocality = String(pickField(row, "locality", options.customMapping) ?? "Gurgaon");
  const locality = normalizeLocality(rawLocality);
  const rawSector = pickField(row, "sector", options.customMapping);
  const sector =
    typeof rawSector === "string" && rawSector.trim()
      ? normalizeLocality(rawSector)
      : extractSector(locality, rawTitle);

  const bhk = parseBhk(pickField(row, "bhk", options.customMapping), rawTitle);
  const projectName = optionalString(pickField(row, "projectName", options.customMapping));
  const title =
    rawTitle ||
    [bhk ? `${bhk} BHK` : null, projectName || locality].filter(Boolean).join(" in ") ||
    "Residential Listing in Gurgaon";

  const floorParsed = parseFloorPair(pickField(row, "floor", options.customMapping));
  const explicitTotalFloors = parseIntegerField(pickField(row, "totalFloors", options.customMapping));

  const rawSourceUrl = optionalString(pickField(row, "sourceUrl", options.customMapping));
  const safeSourceUrl = rawSourceUrl && /^https?:\/\//i.test(rawSourceUrl) ? rawSourceUrl : null;

  const rawImages = parseListField(pickField(row, "imageUrls", options.customMapping)).filter((u) =>
    /^https?:\/\//i.test(u)
  );

  return PropertyInputSchema.parse({
    title,
    priceInr,
    priceDisplay,
    listingType,
    propertyType: normalizePropertyType(pickField(row, "propertyType", options.customMapping), rawTitle),
    bhk,
    bathrooms: parseIntegerField(pickField(row, "bathrooms", options.customMapping)),
    balconies: parseIntegerField(pickField(row, "balconies", options.customMapping)),
    carpetAreaSqft,
    superAreaSqft,
    pricePerSqft,
    city: "Gurgaon",
    locality,
    sector,
    projectName,
    builderName: optionalString(pickField(row, "builderName", options.customMapping)),
    reraId: optionalString(pickField(row, "reraId", options.customMapping)),
    furnishing: normalizeFurnishing(pickField(row, "furnishing", options.customMapping)),
    possessionStatus: normalizePossession(pickField(row, "possessionStatus", options.customMapping)),
    possessionDate: optionalString(pickField(row, "possessionDate", options.customMapping)),
    floorNumber: floorParsed.floorNumber,
    totalFloors: explicitTotalFloors ?? floorParsed.totalFloors,
    facing: optionalString(pickField(row, "facing", options.customMapping)),
    parking: optionalString(pickField(row, "parking", options.customMapping)),
    amenities: parseListField(pickField(row, "amenities", options.customMapping)),
    highlights: String(pickField(row, "highlights", options.customMapping) ?? "").trim(),
    description: String(pickField(row, "description", options.customMapping) ?? "").trim(),
    imageUrls: rawImages,
    postedBy: normalizePostedBy(pickField(row, "postedBy", options.customMapping)),
    dataSource: options.dataSource,
    sourceUrl: safeSourceUrl,
  });
}

function optionalString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function buildPropertyEmbeddingText(p: {
  title: string;
  listingType: string;
  propertyType: string;
  bhk: number | null;
  priceDisplay: string;
  locality: string;
  sector: string | null;
  projectName: string | null;
  builderName: string | null;
  carpetAreaSqft: number | null;
  superAreaSqft: number | null;
  furnishing: string;
  possessionStatus: string;
  amenities: string[];
  highlights: string;
  description: string;
}): string {
  return [
    `${p.title} (${p.listingType === "rent" ? "For Rent" : "For Sale"})`,
    p.bhk ? `${p.bhk} BHK ${p.propertyType}` : p.propertyType,
    `Price: ${p.priceDisplay}`,
    `Location: ${[p.projectName, p.locality, p.sector, "Gurgaon"].filter(Boolean).join(", ")}`,
    p.builderName ? `Builder: ${p.builderName}` : "",
    p.carpetAreaSqft ? `Carpet area: ${p.carpetAreaSqft} sq ft` : "",
    p.superAreaSqft ? `Super area: ${p.superAreaSqft} sq ft` : "",
    `Furnishing: ${p.furnishing.replace(/_/g, " ")}`,
    `Possession: ${p.possessionStatus.replace(/_/g, " ")}`,
    p.amenities.length ? `Amenities: ${p.amenities.join(", ")}` : "",
    p.highlights ? `Highlights: ${p.highlights}` : "",
    p.description ? `Details: ${p.description}` : "",
  ]
    .filter(Boolean)
    .join(". ");
}
