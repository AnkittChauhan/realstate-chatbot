import { describe, expect, it, vi } from "vitest";
import {
  AuthorizedUrlDataSource,
  isPathAllowedByRobots,
  looksLikeBotChallenge,
} from "@/lib/ingestion/authorized-url-adapter";
import { FileImportDataSource } from "@/lib/ingestion/file-import-adapter";

describe("ingestion adapters", () => {
  it("parses CSV listings with MagicBricks-style columns", async () => {
    const csv = `Title,Price,Area,Locality,BHK,Status
"3 BHK in DLF Phase 4","₹2.9 Cr","1800 sq ft","DLF Ph 4",3,"Ready to Move"
"2 BHK Rental Sec 56","₹42,000/mo","1100 sq ft","Sector 56",2,"Ready to Move"`;

    const adapter = new FileImportDataSource();
    const batch = await adapter.ingest({ fileName: "sample.csv", content: csv });
    expect(batch.status).toBe("success");
    expect(batch.items).toHaveLength(2);
    expect(batch.items[0].priceInr).toBe(29000000);
    expect(batch.items[1].listingType).toBe("rent");
  });

  it("respects robots.txt Disallow rules", () => {
    const robots = `User-agent: *\nDisallow: /private/\nDisallow: /search?\nAllow: /public/`;
    expect(isPathAllowedByRobots(robots, "/private/listings")).toBe(false);
    expect(isPathAllowedByRobots(robots, "/public/page")).toBe(true);
  });

  it("stops cleanly on CAPTCHA and HTTP 403 without bypassing", async () => {
    expect(looksLikeBotChallenge("<div>Please verify you are human - reCAPTCHA</div>")).toBe(true);

    const mock403 = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/robots.txt")) {
        return new Response("User-agent: *\nAllow: /", { status: 200 });
      }
      return new Response("Forbidden", { status: 403 });
    });

    const adapter = new AuthorizedUrlDataSource();
    const res = await adapter.ingest({
      url: "https://example.com/listing/1",
      fetchImpl: mock403 as typeof fetch,
      minDelayMs: 0,
      ignoreEnvGateForTest: true,
    });
    expect(res.status).toBe("blocked");
    expect(res.items).toHaveLength(0);
  });
});
