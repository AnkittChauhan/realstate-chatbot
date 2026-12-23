import { createHash } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { AuraDatabase } from "@/lib/db/sqlite";
import { buildPropertyEmbeddingText } from "@/lib/ingestion/normalizer";
import { PropertyRecord } from "@/lib/schema/property";

export function getEmbeddingConfig() {
  const model = process.env.GEMINI_EMBEDDING_MODEL?.trim() || "gemini-embedding-001";
  const parsedDim = Number.parseInt(process.env.GEMINI_EMBEDDING_DIM || "768", 10);
  const dimensions = [768, 1536, 3072].includes(parsedDim) ? parsedDim : 768;
  return { model, dimensions };
}

export function l2Normalize(vector: number[] | Float32Array): number[] {
  let sumSq = 0;
  for (let i = 0; i < vector.length; i++) {
    sumSq += vector[i] * vector[i];
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm === 0) {
    return Array.from(vector);
  }
  const out = new Array<number>(vector.length);
  for (let i = 0; i < vector.length; i++) {
    out[i] = vector[i] / norm;
  }
  return out;
}

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom > 0 ? dot / denom : 0;
}

export function computeEmbeddingTextHash(text: string, model: string, dimensions: number): string {
  return createHash("sha256").update(`${model}|${dimensions}|${text}`).digest("hex").slice(0, 20);
}

export async function embedSingleText(
  ai: GoogleGenAI,
  text: string,
  role: "document" | "query",
  title?: string
): Promise<number[]> {
  const { model, dimensions } = getEmbeddingConfig();
  const isEmbedding2 = model.includes("embedding-2");

  const contents = isEmbedding2
    ? role === "query"
      ? `task: search result | query: ${text}`
      : `title: ${title || "Property listing"} | text: ${text}`
    : text;

  const response = await ai.models.embedContent({
    model,
    contents,
    config: isEmbedding2
      ? { outputDimensionality: dimensions }
      : {
          outputDimensionality: dimensions,
          taskType: role === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
        },
  });

  const values = response.embeddings?.[0]?.values;
  if (!values || values.length === 0) {
    throw new Error(`No embedding returned by ${model}.`);
  }

  // gemini-embedding-001 reduced dims (< 3072) require explicit L2 normalization.
  return !isEmbedding2 && dimensions < 3072 ? l2Normalize(values) : values;
}

export async function indexMissingPropertyEmbeddings(
  db: AuraDatabase,
  apiKey?: string,
  options?: { force?: boolean; limit?: number }
): Promise<{ indexed: number; skipped: number; failed: number; model: string; dimensions: number }> {
  const key = apiKey ?? process.env.GEMINI_API_KEY;
  const { model, dimensions } = getEmbeddingConfig();
  if (!key || key === "your_gemini_api_key_here") {
    return { indexed: 0, skipped: 0, failed: 0, model, dimensions };
  }

  const ai = new GoogleGenAI({ apiKey: key });
  const properties = db.listProperties({ limit: options?.limit ?? 200 });
  const existing = db.getEmbeddings(model, dimensions);
  const existingHashMap = new Map(existing.map((e) => [e.propertyId, e.textHash]));

  let indexed = 0;
  let skipped = 0;
  let failed = 0;

  for (const prop of properties) {
    const docText = buildPropertyEmbeddingText(prop);
    const textHash = computeEmbeddingTextHash(docText, model, dimensions);
    if (!options?.force && existingHashMap.get(prop.id) === textHash) {
      skipped++;
      continue;
    }

    try {
      const vector = await embedSingleText(ai, docText, "document", prop.title);
      db.upsertEmbedding(prop.id, model, dimensions, vector, textHash);
      indexed++;
    } catch {
      failed++;
    }
  }

  return { indexed, skipped, failed, model, dimensions };
}

export function scorePropertiesByVector(
  db: AuraDatabase,
  queryVector: number[],
  candidateIds?: Set<string>,
  limit = 40
): Array<{ propertyId: string; score: number }> {
  const { model, dimensions } = getEmbeddingConfig();
  const rows = db.getEmbeddings(model, dimensions);
  const scored: Array<{ propertyId: string; score: number }> = [];

  for (const row of rows) {
    if (candidateIds && !candidateIds.has(row.propertyId)) continue;
    if (row.vector.length !== queryVector.length) continue;
    scored.push({
      propertyId: row.propertyId,
      score: cosineSimilarity(queryVector, row.vector),
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

export function formatCompactPropertySummary(p: PropertyRecord): Record<string, unknown> {
  return {
    id: p.id,
    title: p.title,
    listingType: p.listingType,
    propertyType: p.propertyType,
    priceDisplay: p.priceDisplay,
    priceInr: p.priceInr,
    bhk: p.bhk,
    bathrooms: p.bathrooms,
    carpetAreaSqft: p.carpetAreaSqft,
    superAreaSqft: p.superAreaSqft,
    pricePerSqft: p.pricePerSqft,
    locality: p.locality,
    sector: p.sector,
    projectName: p.projectName,
    builderName: p.builderName,
    furnishing: p.furnishing,
    possessionStatus: p.possessionStatus,
    possessionDate: p.possessionDate,
    floorNumber: p.floorNumber,
    totalFloors: p.totalFloors,
    facing: p.facing,
    parking: p.parking,
    openSides: p.openSides,
    floorsAllowed: p.floorsAllowed,
    ratingSummary: p.ratingSummary,
    nearbyLocations: p.nearbyLocations.slice(0, 6),
    amenities: p.amenities.slice(0, 8),
    highlights: p.highlights,
    dataSource: p.dataSource,
    datasetYear: p.datasetYear,
    qualityFlags: p.dataQualityFlags,
    sourceUrl: p.sourceUrl,
  };
}
