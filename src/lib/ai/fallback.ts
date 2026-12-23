import { AuraDatabase } from "@/lib/db/sqlite";
import { hybridPropertySearch } from "@/lib/ai/hybrid-search";
import { calculateEmiAndYield, getLocalityStats } from "@/lib/ai/tools";
import { parseIndianPrice } from "@/lib/ingestion/normalizer";
import {
  BuyerProfile,
  GroundingMode,
  PropertyRecord,
  SearchFilters,
  ToolTraceItem,
  formatInrPrice,
} from "@/lib/schema/property";

export interface FallbackResult {
  text: string;
  properties: PropertyRecord[];
  groundingMode: GroundingMode;
  toolTrace: ToolTraceItem[];
}

export function extractFiltersFromNaturalQuery(message: string, profile: BuyerProfile): SearchFilters {
  const lower = message.toLowerCase();
  const filters: SearchFilters = { query: message, limit: 6 };

  if (/\brent|rental|lease|per month|\/mo|tenant\b/.test(lower)) {
    filters.listingType = "rent";
  } else if (/\bbuy|sale|purchase|invest|emi|crore|\bcr\b\b/.test(lower)) {
    filters.listingType = "sale";
  } else if (profile.goal === "rent") {
    filters.listingType = "rent";
  }

  const bhkMatch = lower.match(/\b(\d+)\s*bhk\b/);
  if (bhkMatch) {
    const bhk = Number.parseInt(bhkMatch[1], 10);
    filters.minBhk = bhk;
    filters.maxBhk = bhk;
  }

  const underMatch = lower.match(/(?:under|below|max|upto|up to|less than)\s*(₹?\s*\d+(?:\.\d+)?\s*(?:crores?|crs?|cr|lakhs?|lacs?|l|k))/i);
  if (underMatch) {
    const price = parseIndianPrice(underMatch[1]);
    if (price) filters.maxPriceInr = price;
  }

  const aboveMatch = lower.match(/(?:above|over|min|more than)\s*(₹?\s*\d+(?:\.\d+)?\s*(?:crores?|crs?|cr|lakhs?|lacs?|l|k))/i);
  if (aboveMatch) {
    const price = parseIndianPrice(aboveMatch[1]);
    if (price) filters.minPriceInr = price;
  }

  if (/ready\s*(?:to\s*move)?/.test(lower)) filters.possessionStatus = "ready_to_move";
  if (/under\s*construction|new\s*launch/.test(lower)) filters.possessionStatus = "under_construction";
  if (/fully\s*furnished/.test(lower)) filters.furnishing = "fully_furnished";
  if (/semi[\s-]*furnished/.test(lower)) filters.furnishing = "semi_furnished";
  if (/unfurnished/.test(lower)) filters.furnishing = "unfurnished";

  const knownLocalities = [
    "Golf Course Extension Road",
    "Golf Course Road",
    "Dwarka Expressway",
    "DLF Phase 1",
    "DLF Phase 2",
    "DLF Phase 4",
    "DLF Phase 5",
    "Sushant Lok 1",
    "Sohna Road",
    "New Gurgaon",
    "Sector 43",
    "Sector 47",
    "Sector 48",
    "Sector 50",
    "Sector 54",
    "Sector 56",
    "Sector 57",
    "Sector 58",
    "Sector 62",
    "Sector 65",
    "Sector 66",
    "Sector 67",
    "Sector 81",
    "Sector 82",
    "Sector 102",
    "Sector 104",
    "Sector 108",
    "Sector 113",
  ];
  const matchedLocalities = knownLocalities.filter((loc) => lower.includes(loc.toLowerCase()));
  if (matchedLocalities.length > 0) {
    filters.localities = matchedLocalities;
  }

  const propTypes: SearchFilters["propertyTypes"] = [];
  if (/villa|kothi|house|bungalow/.test(lower)) propTypes.push("villa");
  if (/builder\s*floor/.test(lower)) propTypes.push("builder_floor");
  if (/penthouse/.test(lower)) propTypes.push("penthouse");
  if (/studio/.test(lower)) propTypes.push("studio");
  if (/plot|land/.test(lower)) propTypes.push("plot");
  if (/apartment|flat/.test(lower)) propTypes.push("apartment");
  if (propTypes.length > 0) filters.propertyTypes = propTypes;

  return filters;
}

export async function runFallbackAssistant(
  db: AuraDatabase,
  message: string,
  profile: BuyerProfile
): Promise<FallbackResult> {
  const lower = message.toLowerCase().trim();
  const normalizedWords = lower.replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const toolTrace: ToolTraceItem[] = [];

  // Conversational intents (no property dump!)
  if (/^(hi+|hey+|hello+|yo|namaste|sup|good\s+(morning|afternoon|evening))(\s+(there|aura|ai|bot))?$/.test(normalizedWords)) {
    const stats = db.getDatasetStats();
    const budgetHint = profile.maxBudgetInr
      ? ` up to **${formatInrPrice(profile.maxBudgetInr, profile.goal === "rent" ? "rent" : "sale")}**`
      : "";
    return {
      groundingMode: "fallback",
      properties: [],
      toolTrace,
      text: [
        `Hi **${profile.displayName}**! I'm running in **Dataset Search Mode** right now (no \`GEMINI_API_KEY\` found in \`.env.local\`).`,
        ``,
        `Your local database has **${stats.totalProperties.toLocaleString("en-IN")} Gurgaon listings** (${stats.apartmentCount} flats, ${stats.villaCount} villas, ${stats.plotCount} plots) and **${stats.societyCount} society profiles**.`,
        ``,
        `Try asking:`,
        `- *"3 BHK ready apartments${budgetHint}"*`,
        `- *"Residential plots in Gurgaon under ₹4 Cr"*`,
        `- *"Tell me about Smartworld One DXP facilities"*`,
        `- *"Calculate EMI for a ₹2.5 Cr property"*`,
        ``,
        `To chat freely about anything (general Q&A, greetings, stamp duty, market advice), add \`GEMINI_API_KEY\` to \`.env.local\` and restart the server.`,
      ].join("\n"),
    };
  }

  if (/^(thanks|thank you|thx|ok|okay|cool|nice|great|got it|bye|goodbye)$/.test(normalizedWords)) {
    return {
      groundingMode: "fallback",
      properties: [],
      toolTrace,
      text: `You're welcome! Ask whenever you want to filter Gurgaon flats, villas, plots, society facilities, or calculate an EMI.`,
    };
  }

  if (/^(help|what can you do|how does this work|who are you|menu)$/.test(normalizedWords)) {
    return {
      groundingMode: "fallback",
      properties: [],
      toolTrace,
      text: [
        `In **Dataset Search Mode** (before adding \`GEMINI_API_KEY\` to \`.env.local\`), I can run deterministic lookups on your local data:`,
        `- **Property search:** budget, BHK, locality/sector, possession, furnishing, flat/villa/plot`,
        `- **Society insights:** nearby distances & top facilities (247 projects from apartments.csv)`,
        `- **Stats & EMI:** median ₹/sq.ft. by locality and monthly loan EMI estimates`,
        ``,
        `Add \`GEMINI_API_KEY\` in \`.env.local\` to switch to full conversational AI via \`gemini-helium\`.`,
      ].join("\n"),
    };
  }

  if (/\bsociety|facilit|amenit|distance|near\s+[a-z]|smartworld|m3m\s+crown|camellias/.test(lower)) {
    const cleanedQuery = message
      .replace(
        /\b(tell me about|what is near|what are the|facilities at|facilities in|amenities at|amenities in|distance from|society info|facilities|amenities|nearby|distances|details|info|please|for|the|at|in|of)\b/gi,
        " "
      )
      .replace(/[?.!,]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const societies = db.findSocieties(cleanedQuery || message, 3);
    if (societies.length > 0) {
      toolTrace.push({ name: "get_society_insights", args: { query: cleanedQuery }, resultCount: societies.length });
      const blocks = societies.map((s) => {
        const adv = Object.entries(s.locationAdvantages)
          .slice(0, 5)
          .map(([k, v]) => `${k} (${v})`)
          .join(", ");
        return [
          `**${s.name}** — ${s.subName || s.locality} *(99Acres 2023 snapshot)*`,
          adv ? `- Nearby distances: ${adv}` : "",
          s.topFacilities.length ? `- Top facilities: ${s.topFacilities.slice(0, 10).join(", ")}` : "",
        ]
          .filter(Boolean)
          .join("\n");
      });
      return {
        groundingMode: "fallback",
        properties: [],
        toolTrace,
        text: `${blocks.join("\n\n")}\n\n*Dataset Search Mode — add \`GEMINI_API_KEY\` in \`.env.local\` for full conversational analysis.*`,
      };
    }
  }

  if (/\bemi\b|loan|mortgage/.test(lower)) {
    const amountMatch = lower.match(/(₹?\s*\d+(?:\.\d+)?\s*(?:crores?|crs?|cr|lakhs?|lacs?|l))/i);
    const price = amountMatch ? parseIndianPrice(amountMatch[1]) ?? 20000000 : 20000000;
    const calc = calculateEmiAndYield({
      propertyPriceInr: price,
      downPaymentPercent: 20,
      annualInterestRate: 8.75,
      tenureYears: 20,
    });
    toolTrace.push({ name: "calculate_emi_and_yield", args: { propertyPriceInr: price } });
    return {
      groundingMode: "fallback",
      properties: [],
      toolTrace,
      text: [
        `**EMI Estimate (Dataset Tool Mode — No Gemini Key Yet)**`,
        `- Property price: **${calc.propertyPriceDisplay}**`,
        `- Down payment (20%): **${calc.downPaymentDisplay}**`,
        `- Loan principal: **${calc.loanPrincipalDisplay}** @ ${calc.annualInterestRate}% for ${calc.tenureYears} yrs`,
        `- Estimated EMI: **${calc.monthlyEmiDisplay}**`,
        `- Total interest: **${calc.totalInterestDisplay}**`,
        ``,
        `Add \`GEMINI_API_KEY\` to \`.env.local\` to unlock full conversational advice and custom tax/stamp-duty Q&A.`,
      ].join("\n"),
    };
  }

  if (/\bstats|median|average|trend|compare\s+localit/.test(lower)) {
    const listingType = /\brent\b/.test(lower) ? "rent" : "sale";
    const stats = getLocalityStats(db, undefined, listingType);
    toolTrace.push({ name: "get_locality_stats", args: { listingType }, resultCount: stats.totalMatchedListings });
    const rows = stats.localities
      .slice(0, 8)
      .map(
        (l) =>
          `- **${l.locality}** (n=${l.sampleSize}): Median ${l.medianPriceDisplay}, Range ${l.minPriceDisplay}–${l.maxPriceDisplay}${
            l.avgPricePerSqft ? `, Avg ₹${l.avgPricePerSqft.toLocaleString("en-IN")}/sq ft` : ""
          }`
      );
    return {
      groundingMode: "fallback",
      properties: [],
      toolTrace,
      text: [
        `**Ingested Gurgaon ${listingType === "rent" ? "Rental" : "Sale"} Summary** (${stats.totalMatchedListings} listings)`,
        ...rows,
        ``,
        `*Running in Dataset Search Mode because \`GEMINI_API_KEY\` is not set in \`.env.local\`.*`,
      ].join("\n"),
    };
  }

  const filters = extractFiltersFromNaturalQuery(message, profile);
  filters.excludeOutliers = true;

  // Prevent arbitrary chit-chat (no property filters or domain keywords) from dumping default listings
  const hasExplicitFilter = Boolean(
    filters.minBhk ||
      filters.maxBhk ||
      filters.minPriceInr ||
      filters.maxPriceInr ||
      filters.localities?.length ||
      filters.propertyTypes?.length ||
      filters.possessionStatus ||
      filters.furnishing ||
      /\b(rent|rental|lease|buy|sale|flat|apartment|villa|house|bungalow|plot|land|bhk|bedroom|sector|dlf|gurgaon|gurugram|sohna|dwarka|golf|clubhouse|metro|pool|gym|parking|gated|ready|furnished|show|find|list|recommend|property|properties|home|homes|builder|society|sqft|sq\s*ft)\b/.test(
        lower
      )
  );
  if (!hasExplicitFilter) {
    return {
      groundingMode: "fallback",
      properties: [],
      toolTrace,
      text: [
        `I'm currently in **Dataset Search Mode** (because \`GEMINI_API_KEY\` isn't set in \`.env.local\`), so I only match structured property searches, society info, locality stats, or EMI calculations.`,
        ``,
        `Try something like *"3 BHK ready apartments under ₹3 Cr"* or *"Tell me about Smartworld One DXP facilities"*, or add \`GEMINI_API_KEY\` in \`.env.local\` for open-ended conversation.`,
      ].join("\n"),
    };
  }

  const hits = await hybridPropertySearch(db, filters, { profile, useProfileBoost: true });
  toolTrace.push({ name: "search_properties", args: filters as Record<string, unknown>, resultCount: hits.length });

  if (hits.length === 0) {
    return {
      groundingMode: "fallback",
      properties: [],
      toolTrace,
      text: [
        `I couldn't find any matching Gurgaon listings in your ingested dataset for that exact filter set.`,
        `Try broadening the budget, BHK, or locality (for example: *"3 BHK ready to move under ₹3 Cr"*), or import more CSV/JSON listings via **Import Data**.`,
        ``,
        `*Note: \`GEMINI_API_KEY\` is not configured in \`.env.local\`, so responses currently run in deterministic Dataset Search Mode.*`,
      ].join("\n"),
    };
  }

  const summaryLines = hits.map((h, idx) => {
    const p = h.property;
    const rawArea = p.carpetAreaSqft ?? p.superAreaSqft;
    const area = rawArea ? `${Math.round(rawArea).toLocaleString("en-IN")} sq ft` : "Area N/A";
    const configLabel =
      p.propertyType === "plot"
        ? "Plot"
        : p.bhk
          ? `${p.bhk} BHK`
          : p.propertyType.replace("_", " ");
    const why = h.matchReasons.length ? ` · _${h.matchReasons.slice(0, 2).join(", ")}_` : "";
    return `${idx + 1}. **${p.title}** — **${p.priceDisplay}** (${configLabel}, ${area}, ${p.locality})${why}`;
  });

  const effectiveBudget = filters.maxPriceInr ?? profile.maxBudgetInr;
  const budgetNote = effectiveBudget
    ? ` and budget up to ${formatInrPrice(effectiveBudget, filters.listingType ?? (profile.goal === "rent" ? "rent" : "sale"))}`
    : "";
  const rentCaveat =
    filters.listingType === "rent" && db.getDatasetStats().rentCount === 0
      ? `\n\n*Note: Your ingested 99Acres 2023 dataset is sale-only (0 rent listings). Import a rent CSV or click **+ Sample Rent/Seed** in Data & Import to test rentals.*`
      : "";
  return {
    groundingMode: "fallback",
    properties: hits.map((h) => h.property),
    toolTrace,
    text: [
      `Found **${hits.length} matching listing${hits.length === 1 ? "" : "s"}** from your ingested dataset (personalized for **${profile.displayName}**${budgetNote}):`,
      ``,
      ...summaryLines,
      ``,
      `Click any property card below to inspect its **3D Model Preview**, specs, or compare options. *(Prices reflect the 2023 snapshot where labeled.)*${rentCaveat}`,
    ].join("\n"),
  };
}
