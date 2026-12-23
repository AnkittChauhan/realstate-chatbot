import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db/sqlite";
import { indexMissingPropertyEmbeddings } from "@/lib/ai/embeddings";
import { isGeminiConfigured } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY is not configured in .env.local. Lexical FTS5 search remains active." },
      { status: 400 }
    );
  }

  let force = false;
  try {
    const body = (await req.json()) as { force?: boolean };
    force = Boolean(body?.force);
  } catch {
    // Optional body
  }

  const db = getDb();
  const result = await indexMissingPropertyEmbeddings(db, undefined, { force });
  return NextResponse.json({
    ...result,
    stats: db.getDatasetStats(),
  });
}
