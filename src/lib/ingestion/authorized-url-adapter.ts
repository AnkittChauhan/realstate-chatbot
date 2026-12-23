import { normalizeRawRow } from "@/lib/ingestion/normalizer";
import { IngestionBatch, PropertyDataSource } from "@/lib/ingestion/types";
import { ListingType, PropertyInput } from "@/lib/schema/property";

export interface AuthorizedFetchOptions {
  url: string;
  listingType?: ListingType;
  fetchImpl?: typeof fetch;
  minDelayMs?: number;
  ignoreEnvGateForTest?: boolean;
}

const USER_AGENT = "AuraRealtyLocalReader/0.1 (+respects-robots-txt)";
const BOT_CHALLENGE_PATTERNS = [
  /captcha/i,
  /cf-challenge/i,
  /verify\s+you\s+are\s+human/i,
  /access\s+denied/i,
  /perimeterx/i,
  /akamai\s+bot\s+manager/i,
  /datadome/i,
  /unusual\s+traffic/i,
];

let lastFetchTimestamp = 0;

/**
 * Simple robots.txt parser checking Disallow rules for '*' and our User-Agent.
 */
export function isPathAllowedByRobots(robotsTxt: string, targetPath: string, agentToken = "aurarealtylocalreader"): boolean {
  const lines = robotsTxt.split(/\r?\n/);
  const rules: Array<{ agents: string[]; disallows: string[]; allows: string[] }> = [];
  let current: { agents: string[]; disallows: string[]; allows: string[] } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.split("#")[0].trim();
    if (!line) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const directive = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (directive === "user-agent") {
      if (!current || current.disallows.length > 0 || current.allows.length > 0) {
        current = { agents: [], disallows: [], allows: [] };
        rules.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if (current && directive === "disallow" && value) {
      current.disallows.push(value);
    } else if (current && directive === "allow" && value) {
      current.allows.push(value);
    }
  }

  const matched = rules.filter((r) => r.agents.includes(agentToken) || r.agents.includes("*"));
  const activeGroup =
    matched.find((r) => r.agents.includes(agentToken)) ??
    matched.find((r) => r.agents.includes("*"));

  if (!activeGroup) return true;

  let longestAllow = -1;
  for (const allow of activeGroup.allows) {
    if (targetPath.startsWith(allow) && allow.length > longestAllow) {
      longestAllow = allow.length;
    }
  }
  let longestDisallow = -1;
  for (const disallow of activeGroup.disallows) {
    if (disallow === "/" || targetPath.startsWith(disallow)) {
      if (disallow.length > longestDisallow) longestDisallow = disallow.length;
    }
  }

  return longestDisallow === -1 || longestAllow >= longestDisallow;
}

export function looksLikeBotChallenge(html: string): boolean {
  return BOT_CHALLENGE_PATTERNS.some((pattern) => pattern.test(html));
}

export function extractStructuredListingsFromHtml(
  html: string,
  sourceUrl: string,
  defaultListingType: ListingType = "sale"
): PropertyInput[] {
  const results: PropertyInput[] = [];
  const jsonLdRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  while ((match = jsonLdRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim()) as unknown;
      const nodes = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>)["@graph"])
          ? ((parsed as Record<string, unknown>)["@graph"] as unknown[])
          : [parsed];

      for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        const obj = node as Record<string, unknown>;
        const rawType = String(obj["@type"] ?? "").toLowerCase();
        if (
          rawType.includes("realestatelisting") ||
          rawType.includes("apartment") ||
          rawType.includes("residence") ||
          rawType.includes("house") ||
          rawType.includes("product")
        ) {
          const offers = obj.offers && typeof obj.offers === "object" ? (obj.offers as Record<string, unknown>) : {};
          const address = obj.address && typeof obj.address === "object" ? (obj.address as Record<string, unknown>) : {};
          results.push(
            normalizeRawRow(
              {
                title: obj.name ?? obj.headline ?? "",
                price: offers.price ?? obj.price,
                locality: address.addressLocality ?? address.streetAddress ?? "Gurgaon",
                description: obj.description ?? "",
                imageUrls: typeof obj.image === "string" ? [obj.image] : Array.isArray(obj.image) ? obj.image : [],
                sourceUrl: typeof obj.url === "string" ? obj.url : sourceUrl,
              },
              { dataSource: "authorized_fetch", defaultListingType }
            )
          );
        }
      }
    } catch {
      // Ignore malformed JSON-LD script blocks
    }
  }

  return results;
}

/**
 * Compliant single-URL collector:
 * - Gated by ENABLE_AUTHORIZED_URL_FETCH=true
 * - Checks robots.txt before fetching
 * - Enforces rate limiting
 * - Aborts cleanly on 403/429 or bot/CAPTCHA challenges (never bypasses them)
 */
export class AuthorizedUrlDataSource implements PropertyDataSource<AuthorizedFetchOptions> {
  readonly name = "authorized_fetch";

  async ingest(options: AuthorizedFetchOptions): Promise<IngestionBatch> {
    if (!options.ignoreEnvGateForTest && process.env.ENABLE_AUTHORIZED_URL_FETCH !== "true") {
      return {
        source: this.name,
        status: "blocked",
        items: [],
        skipped: 0,
        errors: [
          "Authorized URL fetch is disabled. Set ENABLE_AUTHORIZED_URL_FETCH=true in .env.local to allow robots.txt-compliant single-URL reads, or import a CSV/JSON file instead.",
        ],
      };
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(options.url);
      if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
        throw new Error("Only http/https URLs are supported.");
      }
    } catch {
      return {
        source: this.name,
        status: "failed",
        items: [],
        skipped: 0,
        errors: ["Invalid URL format."],
      };
    }

    const fetchFn = options.fetchImpl ?? fetch;
    const minDelayMs = options.minDelayMs ?? 2000;
    const elapsed = Date.now() - lastFetchTimestamp;
    if (lastFetchTimestamp > 0 && elapsed < minDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, minDelayMs - elapsed));
    }

    try {
      const robotsUrl = `${parsedUrl.origin}/robots.txt`;
      const robotsRes = await fetchFn(robotsUrl, {
        headers: { "User-Agent": USER_AGENT },
      });
      if (robotsRes.ok) {
        const robotsTxt = await robotsRes.text();
        const fullPath = `${parsedUrl.pathname}${parsedUrl.search}`;
        if (!isPathAllowedByRobots(robotsTxt, fullPath)) {
          return {
            source: this.name,
            status: "blocked",
            items: [],
            skipped: 0,
            errors: [
              `Blocked by ${parsedUrl.origin}/robots.txt for path "${parsedUrl.pathname}". Please export or paste the listing data as CSV/JSON instead.`,
            ],
          };
        }
      }

      lastFetchTimestamp = Date.now();
      const response = await fetchFn(parsedUrl.toString(), {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
        },
      });

      if (response.status === 403 || response.status === 429) {
        return {
          source: this.name,
          status: "blocked",
          items: [],
          skipped: 0,
          errors: [
            `Site responded with HTTP ${response.status} (access restricted or rate limited). Stopping cleanly without retrying. Please import a CSV/JSON snapshot instead.`,
          ],
        };
      }

      if (!response.ok) {
        return {
          source: this.name,
          status: "failed",
          items: [],
          skipped: 0,
          errors: [`Request failed with HTTP ${response.status}.`],
        };
      }

      const html = await response.text();
      if (looksLikeBotChallenge(html)) {
        return {
          source: this.name,
          status: "blocked",
          items: [],
          skipped: 0,
          errors: [
            "Detected a CAPTCHA or bot-verification challenge on this page. Stopping cleanly as required — please export or import the listing data as CSV/JSON instead.",
          ],
        };
      }

      const items = extractStructuredListingsFromHtml(html, parsedUrl.toString(), options.listingType ?? "sale");
      if (items.length === 0) {
        return {
          source: this.name,
          status: "partial",
          items: [],
          skipped: 0,
          errors: [
            "Page loaded cleanly, but no standard JSON-LD RealEstateListing / Offer metadata was found. Use CSV/JSON import for custom schemas.",
          ],
        };
      }

      return {
        source: this.name,
        status: "success",
        items,
        skipped: 0,
        errors: [],
      };
    } catch (err) {
      return {
        source: this.name,
        status: "failed",
        items: [],
        skipped: 0,
        errors: [err instanceof Error ? err.message : "Network error while reading URL."],
      };
    }
  }
}
