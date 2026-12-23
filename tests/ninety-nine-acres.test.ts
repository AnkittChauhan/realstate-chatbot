import { describe, expect, it } from "vitest";
import {
  mapNinetyNineAcresListingRow,
  mapSocietyRow,
} from "@/lib/ingestion/ninety-nine-acres-adapter";

describe("99Acres 2023 adapter", () => {
  it("maps flat row with swapped area/rate columns accurately", () => {
    const res = mapNinetyNineAcresListingRow(
      {
        property_name: "2 BHK Flat in Krishna Colony",
        link: "https://www.99acres.com/2-bhk-gurgaon-spid-C68850746",
        society: "maa bhagwati residency",
        price: "45 Lac",
        area: "₹ 5,000/sq.ft.",
        areaWithType: "Carpet area: 900 (83.61 sq.m.)",
        bedRoom: "2 Bedrooms",
        bathroom: "2 Bathrooms",
        balcony: "1 Balcony",
        address: "Krishna Colony, Gurgaon, Haryana",
        floorNum: "4th   of 4 Floors",
        facing: "West",
        agePossession: "1 to 5 Year Old",
        features: "['Lift(s)', 'Park']",
        furnishDetails: "['3 Fan', '4 Light', 'No AC']",
        rating: "['Safety4 out of 5']",
        property_id: "C68850746",
      },
      "flat"
    );

    expect(res.item).not.toBeNull();
    expect(res.item?.propertyType).toBe("apartment");
    expect(res.item?.priceInr).toBe(4500000);
    expect(res.item?.pricePerSqft).toBe(5000);
    expect(res.item?.carpetAreaSqft).toBe(900);
    expect(res.item?.floorNumber).toBe(4);
    expect(res.item?.totalFloors).toBe(4);
    expect(res.item?.possessionStatus).toBe("ready_to_move");
    expect(res.item?.dataSource).toBe("99acres_2023_csv");
    expect(res.item?.datasetYear).toBe(2023);
    expect(res.item?.ratingSummary).toEqual({ Safety: "4/5" });
  });

  it("excludes non-Gurgaon rows and flags extreme outliers", () => {
    const faridabad = mapNinetyNineAcresListingRow(
      {
        property_name: "5 Bedroom House for sale in Sector 21A Faridabad",
        address: "Faridabad, Haryana",
        price: "5.7 Crore",
        rate: "₹ 105,751/sq.ft.",
      },
      "house"
    );
    expect(faridabad.item).toBeNull();
    expect(faridabad.skipReason).toBe("non_gurgaon");

    const outlier = mapNinetyNineAcresListingRow(
      {
        property_name: "5 Bedroom House in Sector 40 Gurgaon",
        address: "Sector 40, Gurgaon, Haryana",
        price: "5.7 Crore",
        rate: "₹ 105,751/sq.ft.",
        areaWithType: "Plot area 539(50.07 sq.m.)",
        bedRoom: "5 Bedrooms",
      },
      "house"
    );
    expect(outlier.item?.dataQualityFlags).toContain("price_outlier_review");
  });

  it("maps residential plot rows with openSides and cleans undefined possession", () => {
    const res = mapNinetyNineAcresListingRow(
      {
        property_name: "Residential land / Plot in Sector-33 Sohna",
        address: "Sector-33 Sohna, Gurgaon, Haryana",
        price: "3.75 Crore",
        areaWithType: "(209 sq.m.) Plot Area",
        floorNumAllowed: "4",
        noOfOpenSides: "2",
        possession: "undefined",
      },
      "plot"
    );
    expect(res.item?.propertyType).toBe("plot");
    expect(res.item?.openSides).toBe(2);
    expect(res.item?.floorsAllowed).toBe(4);
    expect(res.item?.possessionStatus).toBe("unknown");
    expect(res.item?.carpetAreaSqft).toBeGreaterThan(2200);
  });

  it("maps apartments.csv society metadata rows", () => {
    const soc = mapSocietyRow(
      {
        PropertyName: "Smartworld One DXP",
        PropertySubName: "2, 3, 4 BHK Apartment in Sector 113, Gurgaon",
        NearbyLocations: "['Bajghera Road', 'Park Hospital']",
        LocationAdvantages: "{'Bajghera Road': '800 Meter'}",
        PriceDetails: "{'2 BHK': {'price-range': '₹ 2 - 2.4 Cr'}}",
        TopFacilities: "['Swimming Pool', 'Spa']",
        Link: "https://www.99acres.com/smartworld-one-dxp",
      },
      0
    );
    expect(soc?.name).toBe("Smartworld One DXP");
    expect(soc?.locality).toBe("Sector 113");
    expect(soc?.locationAdvantages["Bajghera Road"]).toBe("800 Meter");
    expect(soc?.topFacilities).toContain("Swimming Pool");
  });
});
