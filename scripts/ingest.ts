import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db/sqlite";
import { AuthorizedUrlDataSource } from "@/lib/ingestion/authorized-url-adapter";
import { FileImportDataSource } from "@/lib/ingestion/file-import-adapter";
import { ingestNinetyNineAcresDirectory } from "@/lib/ingestion/ninety-nine-acres-adapter";
import { SeedDataSource } from "@/lib/ingestion/seed-adapter";
import { indexMissingPropertyEmbeddings } from "@/lib/ai/embeddings";
import { ListingType } from "@/lib/schema/property";

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

async function main() {
  const db = getDb();
  const use99Acres = process.argv.includes("--99acres");
  const useSeed = process.argv.includes("--seed");
  const useEmbed = process.argv.includes("--embed");
  const filePath = getArg("--file");
  const url = getArg("--url");
  const typeArg = getArg("--type") as ListingType | undefined;
  const limitArg = getArg("--limit");

  if (useEmbed) {
    const limit = limitArg ? Number.parseInt(limitArg, 10) : 200;
    const res = await indexMissingPropertyEmbeddings(db, undefined, { limit });
    console.log("Embedding run:", res);
    return;
  }

  if (use99Acres || (!useSeed && !filePath && !url)) {
    const batch = await ingestNinetyNineAcresDirectory();
    const propRes = db.upsertProperties(batch.items);
    const socRes = batch.societies.length > 0 ? db.upsertSocieties(batch.societies) : { inserted: 0, updated: 0 };
    const run = db.recordIngestionRun({
      source: batch.source,
      status: batch.status,
      insertedCount: propRes.inserted,
      updatedCount: propRes.updated,
      skippedCount: batch.skipped,
      errorSummary: [
        batch.nonGurgaonExcluded ? `Non-Gurgaon excluded: ${batch.nonGurgaonExcluded}` : "",
        batch.outliersFlagged ? `Outliers flagged: ${batch.outliersFlagged}` : "",
        socRes.inserted || socRes.updated ? `Societies: +${socRes.inserted}/~${socRes.updated}` : "",
        ...batch.errors.slice(0, 3),
      ]
        .filter(Boolean)
        .join(" | "),
    });
    console.log("99Acres 2023 ingestion complete:", run);
    console.log("File summary:", batch.fileSummaries);
    console.log("Dataset stats:", db.getDatasetStats());
    return;
  }

  if (useSeed) {
    const adapter = new SeedDataSource();
    const batch = await adapter.ingest();
    const result = db.upsertProperties(batch.items);
    const run = db.recordIngestionRun({
      source: batch.source,
      status: batch.status,
      insertedCount: result.inserted,
      updatedCount: result.updated,
      skippedCount: batch.skipped,
      errorSummary: batch.errors.length ? batch.errors.join("; ") : null,
    });
    console.log("Seed ingestion complete:", run);
    return;
  }

  if (filePath) {
    const resolved = path.resolve(process.cwd(), filePath);
    const content = fs.readFileSync(resolved, "utf-8");
    const adapter = new FileImportDataSource();
    const batch = await adapter.ingest({
      fileName: path.basename(resolved),
      content,
      defaultListingType: typeArg,
    });
    const result = db.upsertProperties(batch.items);
    const run = db.recordIngestionRun({
      source: batch.source,
      status: batch.status,
      insertedCount: result.inserted,
      updatedCount: result.updated,
      skippedCount: batch.skipped,
      errorSummary: batch.errors.length ? batch.errors.join("; ") : null,
    });
    console.log("File ingestion complete:", run);
    return;
  }

  if (url) {
    const adapter = new AuthorizedUrlDataSource();
    const batch = await adapter.ingest({ url, listingType: typeArg ?? "sale" });
    const result = batch.items.length > 0 ? db.upsertProperties(batch.items) : { inserted: 0, updated: 0 };
    const run = db.recordIngestionRun({
      source: batch.source,
      status: batch.status,
      insertedCount: result.inserted,
      updatedCount: result.updated,
      skippedCount: batch.skipped,
      errorSummary: batch.errors.length ? batch.errors.join("; ") : null,
    });
    console.log("Authorized URL ingestion result:", run);
  }
}

main().catch((err) => {
  console.error("Ingestion failed:", err);
  process.exit(1);
});
