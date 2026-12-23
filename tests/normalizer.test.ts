import { describe, expect, it } from "vitest";
import {
  computeContentHash,
  normalizeLocality,
  parseAreaToSqft,
  parseFloorPair,
  parseIndianPrice,
} from "@/lib/ingestion/normalizer";

describe("normalizer", () => {
  it("parses Indian prices accurately", () => {
    expect(parseIndianPrice("₹2.45 Cr")).toBe(24500000);
    expect(parseIndianPrice("85 Lac")).toBe(8500000);
    expect(parseIndianPrice("1.2 Crore")).toBe(12000000);
    expect(parseIndianPrice("₹65,000 / month")).toBe(65000);
    expect(parseIndianPrice("Call for Price")).toBeNull();
  });

  it("converts Indian area units into sqft", () => {
    expect(parseAreaToSqft("1800 sq ft")).toBe(1800);
    expect(parseAreaToSqft("200 sqyrd")).toBe(1800);
    expect(parseAreaToSqft("250 gaj")).toBe(2250);
    expect(parseAreaToSqft("100 sqm")).toBe(1076);
  });

  it("normalizes Gurgaon locality aliases and floor strings", () => {
    expect(normalizeLocality("DLF Ph 4, Gurgaon")).toBe("DLF Phase 4");
    expect(normalizeLocality("Sec 65")).toBe("Sector 65");
    expect(parseFloorPair("4th of 12")).toEqual({ floorNumber: 4, totalFloors: 12 });
    expect(parseFloorPair("Ground of 3")).toEqual({ floorNumber: 0, totalFloors: 3 });
  });

  it("produces stable deduplication hashes", () => {
    const h1 = computeContentHash({
      listingType: "sale",
      projectName: "M3M Golfestate",
      locality: "Sector 65",
      bhk: 3,
      carpetAreaSqft: 2380,
      priceInr: 48500000,
      title: "3 BHK M3M Golfestate",
    });
    const h2 = computeContentHash({
      listingType: "sale",
      projectName: "m3m golfestate",
      locality: "sector 65",
      bhk: 3,
      carpetAreaSqft: 2390,
      priceInr: 48600000,
      title: "3 BHK M3M Golfestate",
    });
    expect(h1).toBe(h2);
  });
});
