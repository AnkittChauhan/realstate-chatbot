import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db/sqlite";
import { AuthorizedUrlDataSource } from "@/lib/ingestion/authorized-url-adapter";
import {
  FileImportDataSource,
  previewHeadersFromContent,
} from "@/lib/ingestion/file-import-adapter";
import {
  detectLocalNinetyNineAcresFiles,
  ingestNinetyNineAcresDirectory,
} from "@/lib/ingestion/ninety-nine-acres-adapter";
import { SeedDataSource } from "@/lib/ingestion/seed-adapter";
import { ListingTypeSchema } from "@/lib/schema/property";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IngestRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("99acres_local"),
  }),
  z.object({
    mode: z.literal("seed"),
  }),
  z.object({
    mode: z.literal("preview"),
    fileName: z.string().min(1).max(200),
    content: z.string().min(1).max(8_000_000),
  }),
  z.object({
    mode: z.literal("file"),
    fileName: z.string().min(1).max(200),
    content: z.string().min(1).max(8_000_000),
    defaultListingType: ListingTypeSchema.optional(),
    customMapping: z.record(z.string(), z.string()).optional(),
  }),
  z.object({
    mode: z.literal("url"),
    url: z.string().url(),
    listingType: ListingTypeSchema.optional(),
  }),
]);

export async function GET() {
  const db = getDb();
  return NextResponse.json({
    stats: db.getDatasetStats(),
    runs: db.listIngestionRuns(20),
    localFiles: detectLocalNinetyNineAcresFiles(),
    authorizedFetchEnabled: process.env.ENABLE_AUTHORIZED_URL_FETCH === "true",
  });
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = IngestRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid ingest payload.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const db = getDb();
  const payload = parsed.data;

  if (payload.mode === "preview") {
    return NextResponse.json(previewHeadersFromContent(payload.fileName, payload.content));
  }

  if (payload.mode === "99acres_local") {
    const batch = await ingestNinetyNineAcresDirectory();
    const res =
      batch.items.length > 0 ? db.upsertProperties(batch.items) : { inserted: 0, updated: 0, ids: [] };
    const socRes =
      batch.societies.length > 0 ? db.upsertSocieties(batch.societies) : { inserted: 0, updated: 0 };
    const summaryParts = [
      batch.nonGurgaonExcluded ? `Non-Gurgaon excluded: ${batch.nonGurgaonExcluded}` : "",
      batch.outliersFlagged ? `Outliers flagged: ${batch.outliersFlagged}` : "",
      socRes.inserted || socRes.updated ? `Societies: +${socRes.inserted}/~${socRes.updated}` : "",
      ...batch.errors.slice(0, 3),
    ].filter(Boolean);
    const run = db.recordIngestionRun({
      source: batch.source,
      status: batch.status,
      insertedCount: res.inserted,
      updatedCount: res.updated,
      skippedCount: batch.skipped,
      errorSummary: summaryParts.length ? summaryParts.join(" | ") : null,
    });
    return NextResponse.json({
      run,
      fileSummaries: batch.fileSummaries,
      nonGurgaonExcluded: batch.nonGurgaonExcluded,
      outliersFlagged: batch.outliersFlagged,
      societiesLoaded: socRes.inserted + socRes.updated,
      errors: batch.errors,
      stats: db.getDatasetStats(),
    });
  }

  if (payload.mode === "seed") {
    const adapter = new SeedDataSource();
    const batch = await adapter.ingest();
    const res = db.upsertProperties(batch.items);
    const run = db.recordIngestionRun({
      source: batch.source,
      status: batch.status,
      insertedCount: res.inserted,
      updatedCount: res.updated,
      skippedCount: batch.skipped,
      errorSummary: batch.errors.length ? batch.errors.join(" | ") : null,
    });
    return NextResponse.json({ run, errors: batch.errors, stats: db.getDatasetStats() });
  }

  if (payload.mode === "file") {
    const adapter = new FileImportDataSource();
    const batch = await adapter.ingest({
      fileName: payload.fileName,
      content: payload.content,
      defaultListingType: payload.defaultListingType,
      customMapping: payload.customMapping as Record<string, string> | undefined,
    });
    const res =
      batch.items.length > 0 ? db.upsertProperties(batch.items) : { inserted: 0, updated: 0, ids: [] };
    const run = db.recordIngestionRun({
      source: batch.source,
      status: batch.status,
      insertedCount: res.inserted,
      updatedCount: res.updated,
      skippedCount: batch.skipped,
      errorSummary: batch.errors.length ? batch.errors.join(" | ") : null,
    });
    return NextResponse.json({
      run,
      errors: batch.errors,
      stats: db.getDatasetStats(),
    });
  }

  const urlAdapter = new AuthorizedUrlDataSource();
  const batch = await urlAdapter.ingest({
    url: payload.url,
    listingType: payload.listingType ?? "sale",
  });
  const res =
    batch.items.length > 0 ? db.upsertProperties(batch.items) : { inserted: 0, updated: 0, ids: [] };
  const run = db.recordIngestionRun({
    source: batch.source,
    status: batch.status,
    insertedCount: res.inserted,
    updatedCount: res.updated,
    skippedCount: batch.skipped,
    errorSummary: batch.errors.length ? batch.errors.join(" | ") : null,
  });
  return NextResponse.json(
    { run, errors: batch.errors, stats: db.getDatasetStats() },
    { status: batch.status === "blocked" ? 403 : 200 }
  );
}
