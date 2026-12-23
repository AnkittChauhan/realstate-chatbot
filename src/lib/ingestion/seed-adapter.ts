import fs from "node:fs";
import path from "node:path";
import { normalizeRawRow } from "@/lib/ingestion/normalizer";
import { IngestionBatch, PropertyDataSource } from "@/lib/ingestion/types";

export interface SeedAdapterOptions {
  seedPath?: string;
}

export class SeedDataSource implements PropertyDataSource<SeedAdapterOptions | void> {
  readonly name = "seed_sample";

  async ingest(options?: SeedAdapterOptions | void): Promise<IngestionBatch> {
    const filePath = options?.seedPath ?? path.resolve(process.cwd(), "data/seed-gurgaon.json");
    if (!fs.existsSync(filePath)) {
      return {
        source: this.name,
        status: "failed",
        items: [],
        skipped: 0,
        errors: [`Seed dataset not found at ${filePath}`],
      };
    }

    const rawText = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(rawText) as Array<Record<string, unknown>>;
    const items = [];
    const errors: string[] = [];
    let skipped = 0;

    for (let i = 0; i < parsed.length; i++) {
      try {
        items.push(
          normalizeRawRow(parsed[i], {
            dataSource: "seed_sample",
          })
        );
      } catch (err) {
        skipped++;
        errors.push(`Row ${i + 1}: ${err instanceof Error ? err.message : "Invalid row"}`);
      }
    }

    return {
      source: this.name,
      status: errors.length === 0 ? "success" : items.length > 0 ? "partial" : "failed",
      items,
      skipped,
      errors,
    };
  }
}
