import Papa from "papaparse";
import { normalizeRawRow } from "@/lib/ingestion/normalizer";
import { FileImportOptions, IngestionBatch, PropertyDataSource } from "@/lib/ingestion/types";
import { DataSource, PropertyInput } from "@/lib/schema/property";

export function detectFileFormat(fileName: string, content: string): "csv" | "json" | "jsonl" {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".jsonl") || lower.endsWith(".ndjson")) return "jsonl";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".csv")) return "csv";

  const trimmed = content.trim();
  if (trimmed.startsWith("[")) return "json";
  if (trimmed.startsWith("{")) {
    return trimmed.includes("\n{") ? "jsonl" : "json";
  }
  return "csv";
}

export class FileImportDataSource implements PropertyDataSource<FileImportOptions> {
  readonly name = "file_import";

  async ingest(options: FileImportOptions): Promise<IngestionBatch> {
    const format = options.format ?? detectFileFormat(options.fileName, options.content);
    const dataSource: DataSource = format === "csv" ? "csv_import" : "json_import";
    let rawRows: Array<Record<string, unknown>> = [];
    const errors: string[] = [];

    try {
      if (format === "csv") {
        const result = Papa.parse<Record<string, unknown>>(options.content, {
          header: true,
          skipEmptyLines: "greedy",
          transformHeader: (h) => h.trim(),
        });
        if (result.errors.length > 0) {
          for (const err of result.errors.slice(0, 5)) {
            errors.push(`CSV parse warning (row ${err.row ?? "?"}): ${err.message}`);
          }
        }
        rawRows = result.data;
      } else if (format === "json") {
        const parsed = JSON.parse(options.content) as unknown;
        if (Array.isArray(parsed)) {
          rawRows = parsed as Array<Record<string, unknown>>;
        } else if (parsed && typeof parsed === "object") {
          const obj = parsed as Record<string, unknown>;
          if (Array.isArray(obj.listings)) {
            rawRows = obj.listings as Array<Record<string, unknown>>;
          } else if (Array.isArray(obj.properties)) {
            rawRows = obj.properties as Array<Record<string, unknown>>;
          } else if (Array.isArray(obj.data)) {
            rawRows = obj.data as Array<Record<string, unknown>>;
          } else {
            rawRows = [obj];
          }
        } else {
          throw new Error("JSON must contain an object or an array of listing objects.");
        }
      } else {
        const lines = options.content
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        for (let i = 0; i < lines.length; i++) {
          try {
            const parsed = JSON.parse(lines[i]);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              rawRows.push(parsed as Record<string, unknown>);
            }
          } catch {
            errors.push(`JSONL line ${i + 1}: Invalid JSON object.`);
          }
        }
      }
    } catch (err) {
      return {
        source: dataSource,
        status: "failed",
        items: [],
        skipped: 0,
        errors: [err instanceof Error ? err.message : "Failed to parse uploaded file."],
      };
    }

    const items: PropertyInput[] = [];
    let skipped = 0;

    for (let i = 0; i < rawRows.length; i++) {
      const row = rawRows[i];
      if (!row || Object.values(row).every((v) => v === null || v === undefined || String(v).trim() === "")) {
        continue;
      }
      try {
        items.push(
          normalizeRawRow(row, {
            dataSource,
            defaultListingType: options.defaultListingType,
            customMapping: options.customMapping,
          })
        );
      } catch (err) {
        skipped++;
        errors.push(`Row ${i + 1}: ${err instanceof Error ? err.message : "Invalid listing fields"}`);
      }
    }

    const status =
      items.length === 0
        ? "failed"
        : errors.length > 0 || skipped > 0
          ? "partial"
          : "success";

    return {
      source: dataSource,
      status,
      items,
      skipped,
      errors: errors.slice(0, 20),
    };
  }
}

export function previewHeadersFromContent(fileName: string, content: string): {
  format: "csv" | "json" | "jsonl";
  headers: string[];
  sampleRow: Record<string, unknown> | null;
} {
  const format = detectFileFormat(fileName, content);
  if (format === "csv") {
    const parsed = Papa.parse<Record<string, unknown>>(content, {
      header: true,
      preview: 2,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
    });
    return {
      format,
      headers: parsed.meta.fields ?? [],
      sampleRow: parsed.data[0] ?? null,
    };
  }
  try {
    const first =
      format === "jsonl"
        ? JSON.parse(content.split(/\r?\n/).find((l) => l.trim()) ?? "{}")
        : (() => {
            const d = JSON.parse(content);
            if (Array.isArray(d)) return d[0] ?? {};
            return d.listings?.[0] ?? d.properties?.[0] ?? d.data?.[0] ?? d;
          })();
    const row = first && typeof first === "object" ? (first as Record<string, unknown>) : {};
    return { format, headers: Object.keys(row), sampleRow: row };
  } catch {
    return { format, headers: [], sampleRow: null };
  }
}
