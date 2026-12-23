import { z } from "zod";
import { AuraDatabase } from "@/lib/db/sqlite";
import { formatCompactPropertySummary } from "@/lib/ai/embeddings";
import { hybridPropertySearch } from "@/lib/ai/hybrid-search";
import {
  BuyerProfile,
  FurnishingSchema,
  ListingTypeSchema,
  PossessionStatusSchema,
  PropertyRecord,
  PropertyTypeSchema,
  formatInrPrice,
} from "@/lib/schema/property";

export interface ToolExecutionResult {
  payload: Record<string, unknown>;
  properties: PropertyRecord[];
  resultCount?: number;
}

const SearchArgsSchema = z.object({
  query: z.string().optional(),
  listingType: ListingTypeSchema.optional(),
  propertyTypes: z.array(PropertyTypeSchema).optional(),
  minPriceInr: z.number().nonnegative().optional(),
  maxPriceInr: z.number().positive().optional(),
  minBhk: z.number().int().min(1).max(15).optional(),
  maxBhk: z.number().int().min(1).max(15).optional(),
  localities: z.array(z.string()).optional(),
  furnishing: FurnishingSchema.optional(),
  possessionStatus: PossessionStatusSchema.optional(),
  minAreaSqft: z.number().positive().optional(),
  excludeOutliers: z.boolean().optional(),
  limit: z.number().int().min(1).max(12).optional(),
});

const GetDetailsArgsSchema = z.object({
  propertyId: z.string().min(1),
});

const SocietyArgsSchema = z.object({
  query: z.string().min(1),
  limit: z.number().int().min(1).max(8).optional(),
});

const CompareArgsSchema = z.object({
  propertyIds: z.array(z.string().min(1)).min(2).max(4),
});

const EmiArgsSchema = z.object({
  propertyPriceInr: z.number().positive(),
  downPaymentPercent: z.number().min(0).max(95).default(20),
  annualInterestRate: z.number().min(0.1).max(25).default(8.75),
  tenureYears: z.number().min(1).max(35).default(20),
  expectedMonthlyRentInr: z.number().nonnegative().optional(),
});

const LocalityStatsArgsSchema = z.object({
  locality: z.string().optional(),
  listingType: ListingTypeSchema.default("sale"),
});

const UpdatePrefsArgsSchema = z.object({
  goal: z.enum(["buy", "rent", "invest"]).optional(),
  minBudgetInr: z.number().int().nonnegative().nullable().optional(),
  maxBudgetInr: z.number().int().nonnegative().nullable().optional(),
  preferredLocalities: z.array(z.string()).optional(),
  preferredBhk: z.array(z.number().int().min(1).max(10)).optional(),
  possessionPref: PossessionStatusSchema.optional(),
  furnishing: FurnishingSchema.optional(),
  commuteHub: z.string().optional(),
  notes: z.string().optional(),
});

export function calculateEmiAndYield(input: z.infer<typeof EmiArgsSchema>) {
  const downPaymentInr = Math.round((input.propertyPriceInr * input.downPaymentPercent) / 100);
  const loanPrincipalInr = Math.max(input.propertyPriceInr - downPaymentInr, 0);
  const monthlyRate = input.annualInterestRate / 12 / 100;
  const totalMonths = Math.round(input.tenureYears * 12);

  let monthlyEmiInr = 0;
  if (loanPrincipalInr > 0 && totalMonths > 0) {
    if (monthlyRate === 0) {
      monthlyEmiInr = loanPrincipalInr / totalMonths;
    } else {
      const factor = Math.pow(1 + monthlyRate, totalMonths);
      monthlyEmiInr = (loanPrincipalInr * monthlyRate * factor) / (factor - 1);
    }
  }

  const totalPaymentInr = monthlyEmiInr * totalMonths;
  const totalInterestInr = Math.max(totalPaymentInr - loanPrincipalInr, 0);

  const grossRentalYieldPercent =
    input.expectedMonthlyRentInr && input.expectedMonthlyRentInr > 0
      ? Number((((input.expectedMonthlyRentInr * 12) / input.propertyPriceInr) * 100).toFixed(2))
      : null;

  return {
    propertyPriceInr: Math.round(input.propertyPriceInr),
    propertyPriceDisplay: formatInrPrice(Math.round(input.propertyPriceInr), "sale"),
    downPaymentPercent: input.downPaymentPercent,
    downPaymentInr,
    downPaymentDisplay: formatInrPrice(downPaymentInr, "sale"),
    loanPrincipalInr: Math.round(loanPrincipalInr),
    loanPrincipalDisplay: formatInrPrice(Math.round(loanPrincipalInr), "sale"),
    annualInterestRate: input.annualInterestRate,
    tenureYears: input.tenureYears,
    monthlyEmiInr: Math.round(monthlyEmiInr),
    monthlyEmiDisplay: `₹${Math.round(monthlyEmiInr).toLocaleString("en-IN")}/mo`,
    totalInterestInr: Math.round(totalInterestInr),
    totalInterestDisplay: formatInrPrice(Math.round(totalInterestInr), "sale"),
    totalPaymentInr: Math.round(totalPaymentInr),
    totalPaymentDisplay: formatInrPrice(Math.round(totalPaymentInr), "sale"),
    grossRentalYieldPercent,
  };
}

export function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : Math.round(sorted[mid]);
}

export function getLocalityStats(db: AuraDatabase, locality?: string, listingType: "sale" | "rent" = "sale") {
  const allRows = db.listProperties({
    listingType,
    localities: locality ? [locality] : undefined,
    limit: 10000,
  });
  const rows = allRows.filter((r) => !r.dataQualityFlags.includes("price_outlier_review"));
  const outliersExcluded = allRows.length - rows.length;

  const groups = new Map<string, PropertyRecord[]>();
  for (const row of rows) {
    const list = groups.get(row.locality) ?? [];
    list.push(row);
    groups.set(row.locality, list);
  }

  const summaries = Array.from(groups.entries()).map(([loc, items]) => {
    const prices = items.map((i) => i.priceInr).filter((p): p is number => typeof p === "number" && p > 0);
    const psf = items.map((i) => i.pricePerSqft).filter((p): p is number => typeof p === "number" && p > 0);
    return {
      locality: loc,
      listingType,
      sampleSize: items.length,
      minPriceDisplay: prices.length ? formatInrPrice(Math.min(...prices), listingType) : "N/A",
      medianPriceDisplay: prices.length ? formatInrPrice(computeMedian(prices), listingType) : "N/A",
      maxPriceDisplay: prices.length ? formatInrPrice(Math.max(...prices), listingType) : "N/A",
      avgPricePerSqft: psf.length ? Math.round(psf.reduce((a, b) => a + b, 0) / psf.length) : null,
      readyToMoveCount: items.filter((i) => i.possessionStatus === "ready_to_move").length,
      lowSampleWarning: items.length < 3,
      datasetYears: Array.from(new Set(items.map((i) => i.datasetYear).filter(Boolean))),
    };
  });

  summaries.sort((a, b) => b.sampleSize - a.sampleSize);
  return {
    totalMatchedListings: rows.length,
    outliersExcluded,
    listingType,
    localities: summaries.slice(0, 25),
  };
}

export function getGeminiToolDeclarations(includeWebSearch: boolean): Array<Record<string, unknown>> {
  const tools: Array<Record<string, unknown>> = [
    {
      type: "function",
      name: "search_properties",
      description:
        "Search the ingested Gurgaon real estate dataset (flats, villas/independent houses, residential plots) using structured filters and semantic/FTS5 query. Always call this before recommending specific listings.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Society name, metro, landmark, corner, park, plot, etc." },
          listingType: { type: "string", enum: ["sale", "rent"] },
          propertyTypes: {
            type: "array",
            items: { type: "string", enum: ["apartment", "builder_floor", "villa", "plot", "penthouse", "studio"] },
          },
          minPriceInr: { type: "number", description: "Minimum price in INR (e.g. 15000000 for 1.5 Cr)." },
          maxPriceInr: { type: "number", description: "Maximum price in INR (e.g. 30000000 for 3 Cr)." },
          minBhk: { type: "number" },
          maxBhk: { type: "number" },
          localities: {
            type: "array",
            items: { type: "string" },
            description: "Gurgaon localities/sectors like 'Sector 65', 'DLF Phase 4', 'Golf Course Road', 'Dwarka Expressway'.",
          },
          furnishing: { type: "string", enum: ["unfurnished", "semi_furnished", "fully_furnished"] },
          possessionStatus: { type: "string", enum: ["ready_to_move", "under_construction"] },
          minAreaSqft: { type: "number" },
          excludeOutliers: { type: "boolean" },
          limit: { type: "number", description: "Max results (1-12, default 6)." },
        },
      },
    },
    {
      type: "function",
      name: "get_society_insights",
      description:
        "Fetch society-level metadata from apartments.csv (247 Gurgaon projects): nearby landmarks with exact distances, top facilities, and BHK price ranges.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Society or sector name (e.g. 'Smartworld One DXP', 'M3M Crown', 'Sector 113')." },
          limit: { type: "number" },
        },
        required: ["query"],
      },
    },
    {
      type: "function",
      name: "get_property_details",
      description: "Retrieve full specifications, amenities, ratings, furnishing items, and provenance for a property ID.",
      parameters: {
        type: "object",
        properties: {
          propertyId: { type: "string" },
        },
        required: ["propertyId"],
      },
    },
    {
      type: "function",
      name: "compare_properties",
      description: "Compare 2 to 4 ingested properties side-by-side across price, ₹/sq ft, area, BHK, floor, ratings, and amenities.",
      parameters: {
        type: "object",
        properties: {
          propertyIds: { type: "array", items: { type: "string" } },
        },
        required: ["propertyIds"],
      },
    },
    {
      type: "function",
      name: "calculate_emi_and_yield",
      description: "Deterministically calculate home loan EMI, total interest, down payment, and optional gross rental yield.",
      parameters: {
        type: "object",
        properties: {
          propertyPriceInr: { type: "number" },
          downPaymentPercent: { type: "number" },
          annualInterestRate: { type: "number" },
          tenureYears: { type: "number" },
          expectedMonthlyRentInr: { type: "number" },
        },
        required: ["propertyPriceInr"],
      },
    },
    {
      type: "function",
      name: "get_locality_stats",
      description: "Compute min, median, max price and avg ₹/sq ft from the ingested dataset (excluding flagged extreme outliers).",
      parameters: {
        type: "object",
        properties: {
          locality: { type: "string" },
          listingType: { type: "string", enum: ["sale", "rent"] },
        },
      },
    },
    {
      type: "function",
      name: "update_buyer_preferences",
      description: "Persist user preferences to their Buyer Profile when they explicitly ask to remember budget, sectors, BHK, goal, or commute hub.",
      parameters: {
        type: "object",
        properties: {
          goal: { type: "string", enum: ["buy", "rent", "invest"] },
          minBudgetInr: { type: "number" },
          maxBudgetInr: { type: "number" },
          preferredLocalities: { type: "array", items: { type: "string" } },
          preferredBhk: { type: "array", items: { type: "number" } },
          possessionPref: { type: "string", enum: ["ready_to_move", "under_construction", "unknown"] },
          furnishing: { type: "string", enum: ["unfurnished", "semi_furnished", "fully_furnished", "unknown"] },
          commuteHub: { type: "string" },
          notes: { type: "string" },
        },
      },
    },
  ];

  if (includeWebSearch) {
    tools.push({ type: "google_search" });
  }
  return tools;
}

export async function executeToolCall(
  db: AuraDatabase,
  name: string,
  rawArgs: Record<string, unknown>,
  options?: { profile?: BuyerProfile; apiKey?: string }
): Promise<ToolExecutionResult> {
  switch (name) {
    case "search_properties": {
      const parsed = SearchArgsSchema.parse(rawArgs);
      const hits = await hybridPropertySearch(db, parsed, {
        profile: options?.profile,
        apiKey: options?.apiKey,
      });
      const properties = hits.map((h) => h.property);
      return {
        properties,
        resultCount: properties.length,
        payload: {
          totalMatches: properties.length,
          results: hits.map((h) => ({
            ...formatCompactPropertySummary(h.property),
            matchReasons: h.matchReasons,
          })),
        },
      };
    }

    case "get_society_insights": {
      const parsed = SocietyArgsSchema.parse(rawArgs);
      const societies = db.findSocieties(parsed.query, parsed.limit ?? 5);
      return {
        properties: [],
        resultCount: societies.length,
        payload: {
          totalMatches: societies.length,
          societies: societies.map((s) => ({
            name: s.name,
            subName: s.subName,
            locality: s.locality,
            locationAdvantages: s.locationAdvantages,
            nearbyLocations: s.nearbyLocations.slice(0, 10),
            topFacilities: s.topFacilities.slice(0, 18),
            priceDetails: s.priceDetails,
            datasetYear: s.datasetYear,
            sourceUrl: s.sourceUrl,
          })),
        },
      };
    }

    case "get_property_details": {
      const parsed = GetDetailsArgsSchema.parse(rawArgs);
      const prop = db.getPropertyById(parsed.propertyId);
      if (!prop) {
        return {
          properties: [],
          resultCount: 0,
          payload: { error: `No property found with id "${parsed.propertyId}".` },
        };
      }
      return {
        properties: [prop],
        resultCount: 1,
        payload: {
          property: formatCompactPropertySummary(prop),
          description: prop.description,
          furnishItems: prop.furnishItems,
          additionalRooms: prop.additionalRooms,
          postedBy: prop.postedBy,
        },
      };
    }

    case "compare_properties": {
      const parsed = CompareArgsSchema.parse(rawArgs);
      const props = db.getPropertiesByIds(parsed.propertyIds);
      const validPsf = props.map((p) => p.pricePerSqft).filter((x): x is number => typeof x === "number");
      const validPrices = props.map((p) => p.priceInr).filter((x): x is number => typeof x === "number");
      return {
        properties: props,
        resultCount: props.length,
        payload: {
          compared: props.map(formatCompactPropertySummary),
          lowestPriceId: validPrices.length
            ? props.reduce((best, curr) => ((curr.priceInr ?? Infinity) < (best.priceInr ?? Infinity) ? curr : best)).id
            : null,
          bestValuePerSqftId: validPsf.length
            ? props.reduce((best, curr) => ((curr.pricePerSqft ?? Infinity) < (best.pricePerSqft ?? Infinity) ? curr : best)).id
            : null,
        },
      };
    }

    case "calculate_emi_and_yield": {
      const parsed = EmiArgsSchema.parse(rawArgs);
      return {
        properties: [],
        payload: calculateEmiAndYield(parsed),
      };
    }

    case "get_locality_stats": {
      const parsed = LocalityStatsArgsSchema.parse(rawArgs);
      const stats = getLocalityStats(db, parsed.locality, parsed.listingType);
      return {
        properties: [],
        resultCount: stats.totalMatchedListings,
        payload: stats,
      };
    }

    case "update_buyer_preferences": {
      const parsed = UpdatePrefsArgsSchema.parse(rawArgs);
      const current = db.getBuyerProfile();
      const updated = db.saveBuyerProfile({
        ...current,
        goal: parsed.goal ?? current.goal,
        minBudgetInr: parsed.minBudgetInr !== undefined ? parsed.minBudgetInr : current.minBudgetInr,
        maxBudgetInr: parsed.maxBudgetInr !== undefined ? parsed.maxBudgetInr : current.maxBudgetInr,
        preferredLocalities: parsed.preferredLocalities ?? current.preferredLocalities,
        preferredBhk: parsed.preferredBhk ?? current.preferredBhk,
        possessionPref: parsed.possessionPref ?? current.possessionPref,
        furnishing: parsed.furnishing ?? current.furnishing,
        commuteHub: parsed.commuteHub ?? current.commuteHub,
        notes: parsed.notes ?? current.notes,
      });
      return {
        properties: [],
        payload: { updated: true, profile: updated },
      };
    }

    default:
      return {
        properties: [],
        payload: { error: `Unknown tool "${name}".` },
      };
  }
}
