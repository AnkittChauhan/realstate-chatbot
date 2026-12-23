import { GoogleGenAI } from "@google/genai";
import { AuraDatabase } from "@/lib/db/sqlite";
import { embedSingleText, scorePropertiesByVector } from "@/lib/ai/embeddings";
import { BuyerProfile, PropertyRecord, SearchFilters } from "@/lib/schema/property";

export interface RankedProperty {
  property: PropertyRecord;
  score: number;
  matchReasons: string[];
}

export function reciprocalRankFusion(
  rankings: Array<{ weight: number; ids: string[] }>,
  k = 60
): Map<string, number> {
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.ids.forEach((id, idx) => {
      const prev = scores.get(id) ?? 0;
      scores.set(id, prev + ranking.weight / (k + idx + 1));
    });
  }
  return scores;
}

export function computeProfileBoost(property: PropertyRecord, profile: BuyerProfile): {
  boost: number;
  reasons: string[];
} {
  let boost = 0;
  const reasons: string[] = [];

  if (
    (profile.goal === "rent" && property.listingType === "rent") ||
    ((profile.goal === "buy" || profile.goal === "invest") && property.listingType === "sale")
  ) {
    boost += 0.008;
  }

  if (profile.maxBudgetInr && property.priceInr && property.priceInr <= profile.maxBudgetInr) {
    boost += 0.006;
    reasons.push("Within your budget");
  }

  if (profile.preferredBhk.length > 0 && property.bhk && profile.preferredBhk.includes(property.bhk)) {
    boost += 0.005;
    reasons.push(`${property.bhk} BHK match`);
  }

  if (profile.preferredLocalities.length > 0) {
    const locLower = `${property.locality} ${property.sector ?? ""}`.toLowerCase();
    const matchedLoc = profile.preferredLocalities.find((pref) =>
      locLower.includes(pref.toLowerCase())
    );
    if (matchedLoc) {
      boost += 0.007;
      reasons.push(`Near ${matchedLoc}`);
    }
  }

  if (profile.possessionPref !== "unknown" && property.possessionStatus === profile.possessionPref) {
    boost += 0.004;
    reasons.push(profile.possessionPref === "ready_to_move" ? "Ready to move" : "Under construction");
  }

  return { boost, reasons };
}

export async function hybridPropertySearch(
  db: AuraDatabase,
  filters: SearchFilters,
  options?: {
    profile?: BuyerProfile;
    useProfileBoost?: boolean;
    apiKey?: string;
  }
): Promise<RankedProperty[]> {
  const limit = Math.min(Math.max(filters.limit ?? 6, 1), 20);
  const candidates = db.listProperties({
    listingType: filters.listingType,
    propertyTypes: filters.propertyTypes,
    minPriceInr: filters.minPriceInr,
    maxPriceInr: filters.maxPriceInr,
    minBhk: filters.minBhk,
    maxBhk: filters.maxBhk,
    localities: filters.localities,
    furnishing: filters.furnishing,
    possessionStatus: filters.possessionStatus,
    minAreaSqft: filters.minAreaSqft,
    dataSource: filters.dataSource,
    excludeOutliers: filters.excludeOutliers,
    limit: 250,
  });

  if (candidates.length === 0) return [];

  const candidateMap = new Map(candidates.map((p) => [p.id, p]));
  const candidateIds = new Set(candidateMap.keys());
  const rankings: Array<{ weight: number; ids: string[] }> = [
    { weight: 1.0, ids: candidates.map((p) => p.id) },
  ];

  const queryText = filters.query?.trim() ?? "";
  if (queryText.length >= 2) {
    const ftsHits = db
      .searchFts(queryText, 60)
      .filter((h) => candidateIds.has(h.id))
      .map((h) => h.id);
    if (ftsHits.length > 0) {
      rankings.push({ weight: 1.8, ids: ftsHits });
    }

    const key = options?.apiKey ?? process.env.GEMINI_API_KEY;
    if (key && key !== "your_gemini_api_key_here") {
      try {
        const ai = new GoogleGenAI({ apiKey: key });
        const qVec = await embedSingleText(ai, queryText, "query");
        const vecHits = scorePropertiesByVector(db, qVec, candidateIds, 60).map((h) => h.propertyId);
        if (vecHits.length > 0) {
          rankings.push({ weight: 1.6, ids: vecHits });
        }
      } catch {
        // Degrade gracefully to SQL + FTS5 when embedding API fails or quota is exhausted
      }
    }
  }

  const rrfScores = reciprocalRankFusion(rankings);
  const profile = options?.profile ?? db.getBuyerProfile();
  const applyBoost = options?.useProfileBoost ?? true;

  const ranked: RankedProperty[] = candidates.map((property) => {
    const base = rrfScores.get(property.id) ?? 0;
    const { boost, reasons } = applyBoost
      ? computeProfileBoost(property, profile)
      : { boost: 0, reasons: [] };
    const completenessBonus =
      (property.priceInr ? 0.004 : 0) +
      (property.carpetAreaSqft || property.superAreaSqft ? 0.003 : 0);
    return {
      property,
      score: base + boost + completenessBonus,
      matchReasons: reasons,
    };
  });

  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, limit);
}
