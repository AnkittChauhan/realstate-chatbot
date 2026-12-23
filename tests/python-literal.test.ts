import { describe, expect, it } from "vitest";
import {
  parseFurnishDetails,
  parsePythonDict,
  parsePythonStringDict,
  parsePythonStringList,
  parseRatingList,
} from "@/lib/ingestion/python-literal";

describe("python-literal parser", () => {
  it("parses single-quoted Python lists safely", () => {
    const out = parsePythonStringList("['Lift(s)', 'Park', 'Security / Fire Alarm']");
    expect(out).toEqual(["Lift(s)", "Park", "Security / Fire Alarm"]);
  });

  it("parses Python dicts including nested structures", () => {
    const dict = parsePythonStringDict("{'Bajghera Road': '800 Meter', 'Park Hospital': '3.1 KM'}");
    expect(dict).toEqual({ "Bajghera Road": "800 Meter", "Park Hospital": "3.1 KM" });

    const nested = parsePythonDict("{'2 BHK': {'area': '1,370 sq.ft.', 'price-range': '₹ 2 - 2.4 Cr'}}");
    expect((nested["2 BHK"] as Record<string, string>)["area"]).toBe("1,370 sq.ft.");
  });

  it("excludes 'No ...' entries in furnishDetails and infers level", () => {
    const semi = parseFurnishDetails("['3 Fan', '4 Light', '1 Wardrobe', 'No AC', 'No Bed']");
    expect(semi.items).toEqual(["3 Fan", "4 Light", "1 Wardrobe"]);
    expect(semi.furnishing).toBe("semi_furnished");

    const unfurn = parseFurnishDetails("['No AC', 'No Bed', 'No Fan']");
    expect(unfurn.items).toEqual([]);
    expect(unfurn.furnishing).toBe("unfurnished");

    const full = parseFurnishDetails(
      "['1 Bed', '1 Sofa', '1 Fridge', '1 TV', '1 AC', '1 Microwave', '1 Wardrobe']"
    );
    expect(full.furnishing).toBe("fully_furnished");
  });

  it("parses 99Acres rating tuples", () => {
    const ratings = parseRatingList(
      "['Environment4 out of 5', 'Safety4 out of 5', 'Connectivity5 out of 5']"
    );
    expect(ratings).toEqual({
      Environment: "4/5",
      Safety: "4/5",
      Connectivity: "5/5",
    });
  });

  it("handles undefined, nan, and empty values cleanly", () => {
    expect(parsePythonStringList("undefined")).toEqual([]);
    expect(parsePythonStringList("nan")).toEqual([]);
    expect(parsePythonDict("")).toEqual({});
  });
});
