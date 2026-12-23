import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/sqlite";
import { getEmbeddingConfig } from "@/lib/ai/embeddings";
import { isGeminiConfigured } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const db = getDb();
  const stats = db.getDatasetStats();
  const emb = getEmbeddingConfig();
  return NextResponse.json({
    ok: true,
    geminiConfigured: isGeminiConfigured(),
    chatModel: process.env.GEMINI_CHAT_MODEL?.trim() || "gemini-helium",
    embeddingModel: emb.model,
    embeddingDim: emb.dimensions,
    authorizedFetchEnabled: process.env.ENABLE_AUTHORIZED_URL_FETCH === "true",
    stats,
  });
}
