import { describe, expect, it } from "vitest";
import { AuraDatabase } from "@/lib/db/sqlite";
import { cosineSimilarity, l2Normalize } from "@/lib/ai/embeddings";
import { reciprocalRankFusion } from "@/lib/ai/hybrid-search";
import { calculateEmiAndYield, executeToolCall, getLocalityStats } from "@/lib/ai/tools";
import { runFallbackAssistant } from "@/lib/ai/fallback";
import { BuyerProfileSchema, PropertyInputSchema } from "@/lib/schema/property";

describe("retrieval, math tools, and sqlite db", () => {
  it("L2-normalizes vectors cleanly for reduced dimensions", () => {
    const norm = l2Normalize([3, 4]);
    expect(norm[0]).toBeCloseTo(0.6, 5);
    expect(norm[1]).toBeCloseTo(0.8, 5);
    expect(cosineSimilarity(norm, [0.6, 0.8])).toBeCloseTo(1, 5);
  });

  it("fuses ranked lists via RRF", () => {
    const fused = reciprocalRankFusion([
      { weight: 1, ids: ["a", "b", "c"] },
      { weight: 1.5, ids: ["b", "a", "d"] },
    ]);
    expect((fused.get("b") ?? 0)).toBeGreaterThan(fused.get("c") ?? 0);
  });

  it("computes EMI and rental yield deterministically", () => {
    const res = calculateEmiAndYield({
      propertyPriceInr: 20000000,
      downPaymentPercent: 20,
      annualInterestRate: 8.5,
      tenureYears: 20,
      expectedMonthlyRentInr: 60000,
    });
    expect(res.loanPrincipalInr).toBe(16000000);
    expect(res.monthlyEmiInr).toBeGreaterThan(130000);
    expect(res.monthlyEmiInr).toBeLessThan(145000);
    expect(res.grossRentalYieldPercent).toBe(3.6);
  });

  it("stores properties, societies, and excludes outliers from locality stats", async () => {
    const db = new AuraDatabase(":memory:", { skipAutoSeed: true });
    const items = [
      PropertyInputSchema.parse({
        title: "3 BHK Test A",
        priceInr: 20000000,
        priceDisplay: "₹2 Cr",
        carpetAreaSqft: 1500,
        pricePerSqft: 13333,
        locality: "Sector 65",
        dataSource: "99acres_2023_csv",
        datasetYear: 2023,
        dataQualityFlags: ["historical_2023_snapshot"],
      }),
      PropertyInputSchema.parse({
        title: "Outlier Test",
        priceInr: 90000000,
        priceDisplay: "₹9 Cr",
        carpetAreaSqft: 500,
        pricePerSqft: 180000,
        locality: "Sector 65",
        dataSource: "99acres_2023_csv",
        datasetYear: 2023,
        dataQualityFlags: ["historical_2023_snapshot", "price_outlier_review"],
      }),
    ];
    db.upsertProperties(items);
    db.upsertSocieties([
      {
        id: "soc_1",
        name: "M3M Golfestate",
        normalizedName: "m3m golfestate",
        subName: "Sector 65, Gurgaon",
        locality: "Sector 65",
        nearbyLocations: ["Rapid Metro"],
        locationAdvantages: { "Rapid Metro": "3 KM" },
        priceDetails: {},
        topFacilities: ["Golf Course"],
        sourceUrl: null,
        dataSource: "99acres_2023_csv",
        datasetYear: 2023,
        importedAt: new Date().toISOString(),
      },
    ]);

    const stats = getLocalityStats(db, "Sector 65", "sale");
    expect(stats.totalMatchedListings).toBe(1);
    expect(stats.outliersExcluded).toBe(1);

    const socTool = await executeToolCall(db, "get_society_insights", { query: "M3M" });
    expect(socTool.resultCount).toBe(1);

    db.upsertSocieties([
      {
        id: "soc_dxp",
        name: "Smartworld One DXP",
        normalizedName: "smartworld one dxp",
        subName: "2, 3, 4 BHK Apartment in Sector 113, Gurgaon",
        locality: "Sector 113",
        nearbyLocations: ["Bajghera Road"],
        locationAdvantages: { "Bajghera Road": "800 Meter" },
        priceDetails: {},
        topFacilities: ["Swimming Pool", "Spa"],
        sourceUrl: null,
        dataSource: "99acres_2023_csv",
        datasetYear: 2023,
        importedAt: new Date().toISOString(),
      },
    ]);
    const fbSoc = await runFallbackAssistant(
      db,
      "Tell me about Smartworld One DXP facilities",
      BuyerProfileSchema.parse({})
    );
    expect(fbSoc.toolTrace[0]?.name).toBe("get_society_insights");
    expect(fbSoc.text).toContain("Smartworld One DXP");
    expect(fbSoc.text).toContain("800 Meter");
    expect(fbSoc.text).toContain("Swimming Pool");

    const hiReply = await runFallbackAssistant(db, "Hi", BuyerProfileSchema.parse({}));
    expect(hiReply.properties).toHaveLength(0);
    expect(hiReply.toolTrace).toHaveLength(0);
    expect(hiReply.text).toContain("Dataset Search Mode");

    const randomChat = await runFallbackAssistant(
      db,
      "how is the weather today",
      BuyerProfileSchema.parse({})
    );
    expect(randomChat.properties).toHaveLength(0);
    expect(randomChat.text).toContain("GEMINI_API_KEY");
    db.close();
  });
});
