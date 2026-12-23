import { z } from "zod";

export const ListingTypeSchema = z.enum(["sale", "rent"]);
export type ListingType = z.infer<typeof ListingTypeSchema>;

export const PropertyTypeSchema = z.enum([
  "apartment",
  "builder_floor",
  "villa",
  "plot",
  "penthouse",
  "studio",
]);
export type PropertyType = z.infer<typeof PropertyTypeSchema>;

export const FurnishingSchema = z.enum([
  "unfurnished",
  "semi_furnished",
  "fully_furnished",
  "unknown",
]);
export type Furnishing = z.infer<typeof FurnishingSchema>;

export const PossessionStatusSchema = z.enum([
  "ready_to_move",
  "under_construction",
  "unknown",
]);
export type PossessionStatus = z.infer<typeof PossessionStatusSchema>;

export const PostedBySchema = z.enum(["owner", "dealer", "builder", "unknown"]);
export type PostedBy = z.infer<typeof PostedBySchema>;

export const DataSourceSchema = z.enum([
  "99acres_2023_csv",
  "seed_sample",
  "csv_import",
  "json_import",
  "authorized_fetch",
  "partner_api",
]);
export type DataSource = z.infer<typeof DataSourceSchema>;

export const PropertyInputSchema = z.object({
  title: z.string().trim().min(2).max(280),
  priceInr: z.number().int().positive().nullable().default(null),
  priceDisplay: z.string().trim().min(1).max(80).default("Price on Request"),
  listingType: ListingTypeSchema.default("sale"),
  propertyType: PropertyTypeSchema.default("apartment"),
  bhk: z.number().int().min(0).max(25).nullable().default(null),
  bathrooms: z.number().int().min(0).max(25).nullable().default(null),
  balconies: z.number().int().min(0).max(25).nullable().default(null),
  carpetAreaSqft: z.number().positive().nullable().default(null),
  superAreaSqft: z.number().positive().nullable().default(null),
  pricePerSqft: z.number().positive().nullable().default(null),
  city: z.string().trim().min(1).default("Gurgaon"),
  locality: z.string().trim().min(1).max(160),
  sector: z.string().trim().max(80).nullable().default(null),
  projectName: z.string().trim().max(180).nullable().default(null),
  builderName: z.string().trim().max(140).nullable().default(null),
  reraId: z.string().trim().max(80).nullable().default(null),
  furnishing: FurnishingSchema.default("unknown"),
  possessionStatus: PossessionStatusSchema.default("unknown"),
  possessionDate: z.string().trim().max(80).nullable().default(null),
  floorNumber: z.number().int().min(-2).max(150).nullable().default(null),
  totalFloors: z.number().int().min(1).max(150).nullable().default(null),
  facing: z.string().trim().max(60).nullable().default(null),
  parking: z.string().trim().max(80).nullable().default(null),
  amenities: z.array(z.string().trim().min(1)).default([]),
  highlights: z.string().trim().max(800).default(""),
  description: z.string().trim().max(4000).default(""),
  imageUrls: z.array(z.string().url()).default([]),
  postedBy: PostedBySchema.default("unknown"),
  dataSource: DataSourceSchema.default("seed_sample"),
  sourceUrl: z.string().url().nullable().default(null),
  datasetYear: z.number().int().min(2000).max(2035).nullable().default(null),
  externalId: z.string().trim().max(80).nullable().default(null),
  additionalRooms: z.array(z.string().trim().min(1)).default([]),
  nearbyLocations: z.array(z.string().trim().min(1)).default([]),
  furnishItems: z.array(z.string().trim().min(1)).default([]),
  ratingSummary: z.record(z.string(), z.string()).default({}),
  openSides: z.number().int().min(0).max(4).nullable().default(null),
  floorsAllowed: z.number().int().min(0).max(50).nullable().default(null),
  dataQualityFlags: z.array(z.string().trim().min(1)).default([]),
});

export type PropertyInput = z.infer<typeof PropertyInputSchema>;

export interface PropertyRecord extends PropertyInput {
  id: string;
  importedAt: string;
  contentHash: string;
  isStale: boolean;
}

export interface SocietyRecord {
  id: string;
  name: string;
  normalizedName: string;
  subName: string;
  locality: string;
  nearbyLocations: string[];
  locationAdvantages: Record<string, string>;
  priceDetails: Record<string, unknown>;
  topFacilities: string[];
  sourceUrl: string | null;
  dataSource: DataSource;
  datasetYear: number | null;
  importedAt: string;
}

export interface SearchFilters {
  query?: string;
  listingType?: ListingType;
  propertyTypes?: PropertyType[];
  minPriceInr?: number;
  maxPriceInr?: number;
  minBhk?: number;
  maxBhk?: number;
  localities?: string[];
  furnishing?: Furnishing;
  possessionStatus?: PossessionStatus;
  minAreaSqft?: number;
  dataSource?: DataSource;
  excludeOutliers?: boolean;
  limit?: number;
}

export const BuyerProfileSchema = z.object({
  id: z.string().default("default"),
  displayName: z.string().trim().min(1).max(80).default("Alex Rivera"),
  goal: z.enum(["buy", "rent", "invest"]).default("buy"),
  minBudgetInr: z.number().int().nonnegative().nullable().default(null),
  maxBudgetInr: z.number().int().nonnegative().nullable().default(30000000),
  preferredLocalities: z
    .array(z.string().trim().min(1))
    .default(["Golf Course Road", "DLF Phase 4", "Sector 65"]),
  preferredBhk: z.array(z.number().int().min(1).max(10)).default([3]),
  propertyTypes: z.array(PropertyTypeSchema).default(["apartment", "villa", "plot"]),
  furnishing: FurnishingSchema.default("unknown"),
  possessionPref: PossessionStatusSchema.default("ready_to_move"),
  commuteHub: z.string().trim().max(120).default("Cyber City, DLF Phase 2"),
  notes: z.string().trim().max(600).default(""),
  updatedAt: z.string().optional(),
});

export type BuyerProfile = z.infer<typeof BuyerProfileSchema>;

export type GroundingMode = "dataset" | "general" | "web" | "mixed" | "fallback";

export interface ToolTraceItem {
  name: string;
  args: Record<string, unknown>;
  resultCount?: number;
}

export interface WebCitation {
  title: string;
  url: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  groundingMode: GroundingMode;
  citedPropertyIds: string[];
  citedProperties?: PropertyRecord[];
  webCitations: WebCitation[];
  toolTrace: ToolTraceItem[];
  imagePreview?: string | null;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  lastInteractionId: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface IngestionRun {
  id: string;
  source: string;
  status: "success" | "partial" | "failed" | "blocked";
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorSummary: string | null;
  createdAt: string;
}

export interface DatasetStats {
  totalProperties: number;
  saleCount: number;
  rentCount: number;
  apartmentCount: number;
  villaCount: number;
  plotCount: number;
  societyCount: number;
  embeddedCount: number;
  sources: Record<string, number>;
  localities: string[];
  lastImportedAt: string | null;
}

export function formatInrPrice(priceInr: number | null, listingType: ListingType = "sale"): string {
  if (!priceInr || priceInr <= 0) return "Price on Request";
  if (listingType === "rent") {
    if (priceInr >= 100000) {
      return `₹${trimZeros(priceInr / 100000)} Lac/mo`;
    }
    return `₹${Math.round(priceInr).toLocaleString("en-IN")}/mo`;
  }
  if (priceInr >= 10000000) {
    return `₹${trimZeros(priceInr / 10000000)} Cr`;
  }
  if (priceInr >= 100000) {
    return `₹${trimZeros(priceInr / 100000)} Lac`;
  }
  return `₹${Math.round(priceInr).toLocaleString("en-IN")}`;
}

function trimZeros(val: number): string {
  return val.toFixed(2).replace(/\.?0+$/, "");
}

export function formatAreaSqft(area: number | null): string {
  if (!area || area <= 0) return "Area N/A";
  return `${Math.round(area).toLocaleString("en-IN")} sq ft`;
}

export function getDataSourceLabel(source: DataSource): string {
  switch (source) {
    case "99acres_2023_csv":
      return "99Acres 2023";
    case "seed_sample":
      return "Sample Seed";
    case "csv_import":
      return "CSV Import";
    case "json_import":
      return "JSON Import";
    case "authorized_fetch":
      return "Authorized Fetch";
    case "partner_api":
      return "Partner API";
  }
}

export function formatPossession(status: PossessionStatus): string {
  switch (status) {
    case "ready_to_move":
      return "Ready to Move";
    case "under_construction":
      return "Under Construction";
    default:
      return "Status Unspecified";
  }
}

export function formatFurnishing(furnishing: Furnishing): string {
  switch (furnishing) {
    case "fully_furnished":
      return "Fully Furnished";
    case "semi_furnished":
      return "Semi-Furnished";
    case "unfurnished":
      return "Unfurnished";
    default:
      return "Furnishing N/A";
  }
}

export function formatPropertyType(type: PropertyType): string {
  switch (type) {
    case "builder_floor":
      return "Builder Floor";
    case "apartment":
      return "Apartment";
    case "villa":
      return "House / Villa";
    case "plot":
      return "Residential Plot";
    case "penthouse":
      return "Penthouse";
    case "studio":
      return "Studio";
  }
}
