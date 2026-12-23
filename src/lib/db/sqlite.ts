import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { computeContentHash } from "@/lib/ingestion/normalizer";
import {
  BuyerProfile,
  BuyerProfileSchema,
  ChatMessage,
  ConversationSummary,
  DatasetStats,
  DataSource,
  Furnishing,
  GroundingMode,
  IngestionRun,
  ListingType,
  PossessionStatus,
  PostedBy,
  PropertyInput,
  PropertyRecord,
  PropertyType,
  SocietyRecord,
  ToolTraceItem,
  WebCitation,
} from "@/lib/schema/property";

const SCHEMA_SQL_PATH = path.resolve(process.cwd(), "src/lib/db/schema.sql");

function loadSchemaSql(): string {
  return fs.readFileSync(SCHEMA_SQL_PATH, "utf-8");
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToProperty(row: Record<string, unknown>): PropertyRecord {
  return {
    id: String(row.id),
    contentHash: String(row.content_hash),
    title: String(row.title),
    priceInr: row.price_inr === null ? null : Number(row.price_inr),
    priceDisplay: String(row.price_display),
    listingType: row.listing_type as ListingType,
    propertyType: row.property_type as PropertyType,
    bhk: row.bhk === null ? null : Number(row.bhk),
    bathrooms: row.bathrooms === null ? null : Number(row.bathrooms),
    balconies: row.balconies === null ? null : Number(row.balconies),
    carpetAreaSqft: row.carpet_area_sqft === null ? null : Number(row.carpet_area_sqft),
    superAreaSqft: row.super_area_sqft === null ? null : Number(row.super_area_sqft),
    pricePerSqft: row.price_per_sqft === null ? null : Number(row.price_per_sqft),
    city: String(row.city),
    locality: String(row.locality),
    sector: row.sector === null ? null : String(row.sector),
    projectName: row.project_name === null ? null : String(row.project_name),
    builderName: row.builder_name === null ? null : String(row.builder_name),
    reraId: row.rera_id === null ? null : String(row.rera_id),
    furnishing: row.furnishing as Furnishing,
    possessionStatus: row.possession_status as PossessionStatus,
    possessionDate: row.possession_date === null ? null : String(row.possession_date),
    floorNumber: row.floor_number === null ? null : Number(row.floor_number),
    totalFloors: row.total_floors === null ? null : Number(row.total_floors),
    facing: row.facing === null ? null : String(row.facing),
    parking: row.parking === null ? null : String(row.parking),
    amenities: safeJsonParse<string[]>(String(row.amenities_json ?? "[]"), []),
    highlights: String(row.highlights ?? ""),
    description: String(row.description ?? ""),
    imageUrls: safeJsonParse<string[]>(String(row.image_urls_json ?? "[]"), []),
    postedBy: row.posted_by as PostedBy,
    dataSource: row.data_source as DataSource,
    sourceUrl: row.source_url === null ? null : String(row.source_url),
    datasetYear: row.dataset_year === null || row.dataset_year === undefined ? null : Number(row.dataset_year),
    externalId: row.external_id === null || row.external_id === undefined ? null : String(row.external_id),
    additionalRooms: safeJsonParse<string[]>(String(row.additional_rooms_json ?? "[]"), []),
    nearbyLocations: safeJsonParse<string[]>(String(row.nearby_locations_json ?? "[]"), []),
    furnishItems: safeJsonParse<string[]>(String(row.furnish_items_json ?? "[]"), []),
    ratingSummary: safeJsonParse<Record<string, string>>(String(row.rating_summary_json ?? "{}"), {}),
    openSides: row.open_sides === null || row.open_sides === undefined ? null : Number(row.open_sides),
    floorsAllowed: row.floors_allowed === null || row.floors_allowed === undefined ? null : Number(row.floors_allowed),
    dataQualityFlags: safeJsonParse<string[]>(String(row.quality_flags_json ?? "[]"), []),
    importedAt: String(row.imported_at),
    isStale: Boolean(row.is_stale),
  };
}

function rowToSociety(row: Record<string, unknown>): SocietyRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    normalizedName: String(row.normalized_name),
    subName: String(row.sub_name ?? ""),
    locality: String(row.locality),
    nearbyLocations: safeJsonParse<string[]>(String(row.nearby_locations_json ?? "[]"), []),
    locationAdvantages: safeJsonParse<Record<string, string>>(String(row.location_advantages_json ?? "{}"), {}),
    priceDetails: safeJsonParse<Record<string, unknown>>(String(row.price_details_json ?? "{}"), {}),
    topFacilities: safeJsonParse<string[]>(String(row.top_facilities_json ?? "[]"), []),
    sourceUrl: row.source_url === null ? null : String(row.source_url),
    dataSource: row.data_source as DataSource,
    datasetYear: row.dataset_year === null ? null : Number(row.dataset_year),
    importedAt: String(row.imported_at),
  };
}

export class AuraDatabase {
  readonly db: Database.Database;

  constructor(dbPath: string, options?: { skipAutoSeed?: boolean }) {
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(loadSchemaSql());
    this.ensureDefaultProfile();
    if (!options?.skipAutoSeed) {
      this.seedSampleOnlyIfEmpty();
    }
  }

  private ensureDefaultProfile(): void {
    const existing = this.db.prepare("SELECT id FROM user_profiles WHERE id = ?").get("default");
    if (!existing) {
      this.saveBuyerProfile(BuyerProfileSchema.parse({}));
    }
  }

  private seedSampleOnlyIfEmpty(): void {
    // Only auto-seed lightweight seed-gurgaon.json if the user hasn't imported 99Acres CSVs yet
    const countRow = this.db.prepare("SELECT COUNT(*) as count FROM properties").get() as { count: number };
    if (countRow.count > 0) return;

    const hasRealCsv = fs.existsSync(path.resolve(process.cwd(), "data/flats.csv"));
    if (hasRealCsv) return; // Let explicit `pnpm ingest --99acres` or UI Import load real dataset cleanly

    const seedPath = path.resolve(process.cwd(), "data/seed-gurgaon.json");
    if (!fs.existsSync(seedPath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(seedPath, "utf-8")) as PropertyInput[];
      const normalized = raw.map((r) => ({
        ...r,
        dataSource: "seed_sample" as const,
        amenities: r.amenities ?? [],
        highlights: r.highlights ?? "",
        description: r.description ?? "",
        imageUrls: r.imageUrls ?? [],
        datasetYear: r.datasetYear ?? null,
        externalId: r.externalId ?? null,
        additionalRooms: r.additionalRooms ?? [],
        nearbyLocations: r.nearbyLocations ?? [],
        furnishItems: r.furnishItems ?? [],
        ratingSummary: r.ratingSummary ?? {},
        openSides: r.openSides ?? null,
        floorsAllowed: r.floorsAllowed ?? null,
        dataQualityFlags: r.dataQualityFlags ?? [],
      }));
      const res = this.upsertProperties(normalized);
      if (res.inserted > 0) {
        this.recordIngestionRun({
          source: "seed_sample",
          status: "success",
          insertedCount: res.inserted,
          updatedCount: res.updated,
          skippedCount: 0,
          errorSummary: null,
        });
      }
    } catch {
      // Leave DB ready for manual import if seed file fails
    }
  }

  upsertProperties(items: PropertyInput[]): { inserted: number; updated: number; ids: string[] } {
    const now = new Date().toISOString();
    const selectByHash = this.db.prepare("SELECT id FROM properties WHERE content_hash = ?");
    const insertStmt = this.db.prepare(`
      INSERT INTO properties (
        id, content_hash, title, price_inr, price_display, listing_type, property_type,
        bhk, bathrooms, balconies, carpet_area_sqft, super_area_sqft, price_per_sqft,
        city, locality, sector, project_name, builder_name, rera_id,
        furnishing, possession_status, possession_date, floor_number, total_floors,
        facing, parking, amenities_json, highlights, description, image_urls_json,
        posted_by, data_source, source_url, dataset_year, external_id,
        additional_rooms_json, nearby_locations_json, furnish_items_json, rating_summary_json,
        open_sides, floors_allowed, quality_flags_json, imported_at, is_stale
      ) VALUES (
        @id, @contentHash, @title, @priceInr, @priceDisplay, @listingType, @propertyType,
        @bhk, @bathrooms, @balconies, @carpetAreaSqft, @superAreaSqft, @pricePerSqft,
        @city, @locality, @sector, @projectName, @builderName, @reraId,
        @furnishing, @possessionStatus, @possessionDate, @floorNumber, @totalFloors,
        @facing, @parking, @amenitiesJson, @highlights, @description, @imageUrlsJson,
        @postedBy, @dataSource, @sourceUrl, @datasetYear, @externalId,
        @additionalRoomsJson, @nearbyLocationsJson, @furnishItemsJson, @ratingSummaryJson,
        @openSides, @floorsAllowed, @qualityFlagsJson, @importedAt, 0
      )
    `);
    const updateStmt = this.db.prepare(`
      UPDATE properties SET
        title = @title,
        price_inr = @priceInr,
        price_display = @priceDisplay,
        property_type = @propertyType,
        bathrooms = @bathrooms,
        balconies = @balconies,
        carpet_area_sqft = @carpetAreaSqft,
        super_area_sqft = @superAreaSqft,
        price_per_sqft = @pricePerSqft,
        sector = @sector,
        project_name = @projectName,
        builder_name = @builderName,
        rera_id = @reraId,
        furnishing = @furnishing,
        possession_status = @possessionStatus,
        possession_date = @possessionDate,
        floor_number = @floorNumber,
        total_floors = @totalFloors,
        facing = @facing,
        parking = @parking,
        amenities_json = @amenitiesJson,
        highlights = @highlights,
        description = @description,
        image_urls_json = @imageUrlsJson,
        posted_by = @postedBy,
        data_source = @dataSource,
        source_url = @sourceUrl,
        dataset_year = @datasetYear,
        external_id = @externalId,
        additional_rooms_json = @additionalRoomsJson,
        nearby_locations_json = @nearbyLocationsJson,
        furnish_items_json = @furnishItemsJson,
        rating_summary_json = @ratingSummaryJson,
        open_sides = @openSides,
        floors_allowed = @floorsAllowed,
        quality_flags_json = @qualityFlagsJson,
        imported_at = @importedAt,
        is_stale = 0
      WHERE content_hash = @contentHash
    `);

    let inserted = 0;
    let updated = 0;
    const ids: string[] = [];

    const tx = this.db.transaction((batch: PropertyInput[]) => {
      for (const item of batch) {
        const contentHash = computeContentHash({
          listingType: item.listingType,
          projectName: item.projectName,
          locality: item.locality,
          bhk: item.bhk,
          carpetAreaSqft: item.carpetAreaSqft,
          superAreaSqft: item.superAreaSqft,
          priceInr: item.priceInr,
          sourceUrl: item.sourceUrl,
          title: item.title,
        });

        const existing = selectByHash.get(contentHash) as { id: string } | undefined;
        const params = {
          id: existing ? existing.id : item.externalId ? `p_${item.externalId}` : `prop_${randomUUID().slice(0, 8)}`,
          contentHash,
          title: item.title,
          priceInr: item.priceInr,
          priceDisplay: item.priceDisplay,
          listingType: item.listingType,
          propertyType: item.propertyType,
          bhk: item.bhk,
          bathrooms: item.bathrooms,
          balconies: item.balconies,
          carpetAreaSqft: item.carpetAreaSqft,
          superAreaSqft: item.superAreaSqft,
          pricePerSqft: item.pricePerSqft,
          city: item.city,
          locality: item.locality,
          sector: item.sector,
          projectName: item.projectName,
          builderName: item.builderName,
          reraId: item.reraId,
          furnishing: item.furnishing,
          possessionStatus: item.possessionStatus,
          possessionDate: item.possessionDate,
          floorNumber: item.floorNumber,
          totalFloors: item.totalFloors,
          facing: item.facing,
          parking: item.parking,
          amenitiesJson: JSON.stringify(item.amenities ?? []),
          highlights: item.highlights ?? "",
          description: item.description ?? "",
          imageUrlsJson: JSON.stringify(item.imageUrls ?? []),
          postedBy: item.postedBy,
          dataSource: item.dataSource,
          sourceUrl: item.sourceUrl,
          datasetYear: item.datasetYear ?? null,
          externalId: item.externalId ?? null,
          additionalRoomsJson: JSON.stringify(item.additionalRooms ?? []),
          nearbyLocationsJson: JSON.stringify(item.nearbyLocations ?? []),
          furnishItemsJson: JSON.stringify(item.furnishItems ?? []),
          ratingSummaryJson: JSON.stringify(item.ratingSummary ?? {}),
          openSides: item.openSides ?? null,
          floorsAllowed: item.floorsAllowed ?? null,
          qualityFlagsJson: JSON.stringify(item.dataQualityFlags ?? []),
          importedAt: now,
        };

        if (existing) {
          updateStmt.run(params);
          updated++;
        } else {
          // Handle rare externalId collision across distinct content hashes
          const idTaken = this.db.prepare("SELECT id FROM properties WHERE id = ?").get(params.id);
          if (idTaken) params.id = `prop_${randomUUID().slice(0, 8)}`;
          insertStmt.run(params);
          inserted++;
        }
        ids.push(params.id);
      }
    });

    tx(items);
    return { inserted, updated, ids };
  }

  upsertSocieties(societies: SocietyRecord[]): { inserted: number; updated: number } {
    const selectStmt = this.db.prepare("SELECT id FROM societies WHERE normalized_name = ?");
    const upsertStmt = this.db.prepare(`
      INSERT INTO societies (
        id, name, normalized_name, sub_name, locality,
        nearby_locations_json, location_advantages_json, price_details_json,
        top_facilities_json, source_url, data_source, dataset_year, imported_at
      ) VALUES (
        @id, @name, @normalizedName, @subName, @locality,
        @nearbyLocationsJson, @locationAdvantagesJson, @priceDetailsJson,
        @topFacilitiesJson, @sourceUrl, @dataSource, @datasetYear, @importedAt
      )
      ON CONFLICT(normalized_name) DO UPDATE SET
        name = excluded.name,
        sub_name = excluded.sub_name,
        locality = excluded.locality,
        nearby_locations_json = excluded.nearby_locations_json,
        location_advantages_json = excluded.location_advantages_json,
        price_details_json = excluded.price_details_json,
        top_facilities_json = excluded.top_facilities_json,
        source_url = excluded.source_url,
        data_source = excluded.data_source,
        dataset_year = excluded.dataset_year,
        imported_at = excluded.imported_at
    `);

    let inserted = 0;
    let updated = 0;
    const tx = this.db.transaction((rows: SocietyRecord[]) => {
      for (const s of rows) {
        const exists = selectStmt.get(s.normalizedName);
        upsertStmt.run({
          id: s.id,
          name: s.name,
          normalizedName: s.normalizedName,
          subName: s.subName,
          locality: s.locality,
          nearbyLocationsJson: JSON.stringify(s.nearbyLocations),
          locationAdvantagesJson: JSON.stringify(s.locationAdvantages),
          priceDetailsJson: JSON.stringify(s.priceDetails),
          topFacilitiesJson: JSON.stringify(s.topFacilities),
          sourceUrl: s.sourceUrl,
          dataSource: s.dataSource,
          datasetYear: s.datasetYear,
          importedAt: s.importedAt,
        });
        if (exists) updated++;
        else inserted++;
      }
    });

    tx(societies);
    return { inserted, updated };
  }

  findSocieties(query: string, limit = 5): SocietyRecord[] {
    const clean = query.toLowerCase().trim();
    if (!clean) {
      const rows = this.db.prepare("SELECT * FROM societies ORDER BY name ASC LIMIT ?").all(limit) as Array<Record<string, unknown>>;
      return rows.map(rowToSociety);
    }
    const pattern = `%${clean.replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, "%")}%`;
    const rows = this.db
      .prepare(`
        SELECT * FROM societies
        WHERE normalized_name LIKE ? OR LOWER(locality) LIKE ? OR LOWER(sub_name) LIKE ?
        ORDER BY name ASC
        LIMIT ?
      `)
      .all(pattern, `%${clean}%`, `%${clean}%`, limit) as Array<Record<string, unknown>>;
    return rows.map(rowToSociety);
  }

  getPropertyById(id: string): PropertyRecord | null {
    const row = this.db.prepare("SELECT * FROM properties WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToProperty(row) : null;
  }

  getPropertiesByIds(ids: string[]): PropertyRecord[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(",");
    const rows = this.db
      .prepare(`SELECT * FROM properties WHERE id IN (${placeholders})`)
      .all(...ids) as Array<Record<string, unknown>>;
    const byId = new Map(rows.map((r) => [String(r.id), rowToProperty(r)]));
    return ids.map((id) => byId.get(id)).filter((p): p is PropertyRecord => Boolean(p));
  }

  listProperties(options?: {
    listingType?: ListingType;
    propertyTypes?: PropertyType[];
    minPriceInr?: number;
    maxPriceInr?: number;
    minBhk?: number;
    maxBhk?: number;
    localities?: string[];
    furnishing?: Furnishing;
    possessionStatus?: PossessionStatus;
    minAreaSqft?: number;
    dataSource?: DataSource;
    excludeOutliers?: boolean;
    limit?: number;
    offset?: number;
  }): PropertyRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (options?.listingType) {
      clauses.push("listing_type = ?");
      params.push(options.listingType);
    }
    if (options?.propertyTypes && options.propertyTypes.length > 0) {
      clauses.push(`property_type IN (${options.propertyTypes.map(() => "?").join(",")})`);
      params.push(...options.propertyTypes);
    }
    if (typeof options?.minPriceInr === "number") {
      clauses.push("price_inr IS NOT NULL AND price_inr >= ?");
      params.push(options.minPriceInr);
    }
    if (typeof options?.maxPriceInr === "number") {
      clauses.push("price_inr IS NOT NULL AND price_inr <= ?");
      params.push(options.maxPriceInr);
    }
    if (typeof options?.minBhk === "number") {
      clauses.push("bhk IS NOT NULL AND bhk >= ?");
      params.push(options.minBhk);
    }
    if (typeof options?.maxBhk === "number") {
      clauses.push("bhk IS NOT NULL AND bhk <= ?");
      params.push(options.maxBhk);
    }
    if (options?.localities && options.localities.length > 0) {
      const locClauses = options.localities.map(
        () =>
          "(LOWER(locality) LIKE ? OR LOWER(COALESCE(sector, '')) LIKE ? OR LOWER(COALESCE(project_name, '')) LIKE ? OR LOWER(title) LIKE ?)"
      );
      clauses.push(`(${locClauses.join(" OR ")})`);
      for (const loc of options.localities) {
        const pattern = `%${loc.toLowerCase().trim()}%`;
        params.push(pattern, pattern, pattern, pattern);
      }
    }
    if (options?.furnishing && options.furnishing !== "unknown") {
      clauses.push("furnishing = ?");
      params.push(options.furnishing);
    }
    if (options?.possessionStatus && options.possessionStatus !== "unknown") {
      clauses.push("possession_status = ?");
      params.push(options.possessionStatus);
    }
    if (typeof options?.minAreaSqft === "number") {
      clauses.push("COALESCE(carpet_area_sqft, super_area_sqft, 0) >= ?");
      params.push(options.minAreaSqft);
    }
    if (options?.dataSource) {
      clauses.push("data_source = ?");
      params.push(options.dataSource);
    }
    if (options?.excludeOutliers) {
      clauses.push("quality_flags_json NOT LIKE '%price_outlier_review%'");
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 10000);
    const offset = Math.max(options?.offset ?? 0, 0);

    const rows = this.db
      .prepare(`SELECT * FROM properties ${where} ORDER BY imported_at DESC, price_inr ASC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as Array<Record<string, unknown>>;
    return rows.map(rowToProperty);
  }

  searchFts(query: string, limit = 60): Array<{ id: string; rank: number }> {
    const tokens = query
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
    if (tokens.length === 0) return [];
    const matchExpr = tokens.map((t) => `${t}*`).join(" OR ");
    try {
      return this.db
        .prepare(
          `SELECT p.id, bm25(properties_fts) AS rank
           FROM properties_fts
           JOIN properties p ON p.rowid = properties_fts.rowid
           WHERE properties_fts MATCH ?
           ORDER BY rank ASC
           LIMIT ?`
        )
        .all(matchExpr, limit) as Array<{ id: string; rank: number }>;
    } catch {
      return [];
    }
  }

  upsertEmbedding(
    propertyId: string,
    modelId: string,
    dimensions: number,
    vector: number[],
    textHash: string
  ): void {
    const floatArr = Float32Array.from(vector);
    const blob = Buffer.from(floatArr.buffer, floatArr.byteOffset, floatArr.byteLength);
    this.db
      .prepare(`
        INSERT INTO property_embeddings (property_id, model_id, dimensions, vector_blob, text_hash, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(property_id) DO UPDATE SET
          model_id = excluded.model_id,
          dimensions = excluded.dimensions,
          vector_blob = excluded.vector_blob,
          text_hash = excluded.text_hash,
          updated_at = excluded.updated_at
      `)
      .run(propertyId, modelId, dimensions, blob, textHash, new Date().toISOString());
  }

  getEmbeddings(modelId: string, dimensions: number): Array<{ propertyId: string; vector: Float32Array; textHash: string }> {
    const rows = this.db
      .prepare("SELECT property_id, vector_blob, text_hash FROM property_embeddings WHERE model_id = ? AND dimensions = ?")
      .all(modelId, dimensions) as Array<{ property_id: string; vector_blob: Buffer; text_hash: string }>;
    return rows.map((r) => {
      const buf = r.vector_blob;
      const copy = new Uint8Array(buf.byteLength);
      copy.set(buf);
      return {
        propertyId: r.property_id,
        vector: new Float32Array(copy.buffer),
        textHash: r.text_hash,
      };
    });
  }

  getDatasetStats(): DatasetStats {
    const totals = this.db
      .prepare(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN listing_type = 'sale' THEN 1 ELSE 0 END) AS sale_count,
          SUM(CASE WHEN listing_type = 'rent' THEN 1 ELSE 0 END) AS rent_count,
          SUM(CASE WHEN property_type IN ('apartment', 'penthouse', 'studio') THEN 1 ELSE 0 END) AS apt_count,
          SUM(CASE WHEN property_type IN ('villa', 'builder_floor') THEN 1 ELSE 0 END) AS villa_count,
          SUM(CASE WHEN property_type = 'plot' THEN 1 ELSE 0 END) AS plot_count,
          MAX(imported_at) AS last_imported
        FROM properties
      `)
      .get() as {
      total: number;
      sale_count: number | null;
      rent_count: number | null;
      apt_count: number | null;
      villa_count: number | null;
      plot_count: number | null;
      last_imported: string | null;
    };

    const embedded = this.db.prepare("SELECT COUNT(*) AS count FROM property_embeddings").get() as { count: number };
    const societies = this.db.prepare("SELECT COUNT(*) AS count FROM societies").get() as { count: number };
    const sourceRows = this.db
      .prepare("SELECT data_source, COUNT(*) AS count FROM properties GROUP BY data_source")
      .all() as Array<{ data_source: string; count: number }>;
    const localityRows = this.db
      .prepare("SELECT locality, COUNT(*) AS cnt FROM properties GROUP BY locality ORDER BY cnt DESC LIMIT 40")
      .all() as Array<{ locality: string; cnt: number }>;

    const sources: Record<string, number> = {};
    for (const sr of sourceRows) sources[sr.data_source] = sr.count;

    return {
      totalProperties: totals.total,
      saleCount: totals.sale_count ?? 0,
      rentCount: totals.rent_count ?? 0,
      apartmentCount: totals.apt_count ?? 0,
      villaCount: totals.villa_count ?? 0,
      plotCount: totals.plot_count ?? 0,
      societyCount: societies.count,
      embeddedCount: embedded.count,
      sources,
      localities: localityRows.map((l) => l.locality),
      lastImportedAt: totals.last_imported,
    };
  }

  recordIngestionRun(run: Omit<IngestionRun, "id" | "createdAt">): IngestionRun {
    const id = `ing_${randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO ingestion_runs (id, source, status, inserted_count, updated_count, skipped_count, error_summary, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(id, run.source, run.status, run.insertedCount, run.updatedCount, run.skippedCount, run.errorSummary, createdAt);
    return { id, createdAt, ...run };
  }

  listIngestionRuns(limit = 20): IngestionRun[] {
    const rows = this.db
      .prepare("SELECT * FROM ingestion_runs ORDER BY created_at DESC LIMIT ?")
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      source: String(r.source),
      status: r.status as IngestionRun["status"],
      insertedCount: Number(r.inserted_count),
      updatedCount: Number(r.updated_count),
      skippedCount: Number(r.skipped_count),
      errorSummary: r.error_summary === null ? null : String(r.error_summary),
      createdAt: String(r.created_at),
    }));
  }

  getBuyerProfile(id = "default"): BuyerProfile {
    const row = this.db.prepare("SELECT * FROM user_profiles WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return BuyerProfileSchema.parse({ id });
    return BuyerProfileSchema.parse({
      id: String(row.id),
      displayName: String(row.display_name),
      goal: row.goal,
      minBudgetInr: row.min_budget_inr === null ? null : Number(row.min_budget_inr),
      maxBudgetInr: row.max_budget_inr === null ? null : Number(row.max_budget_inr),
      preferredLocalities: safeJsonParse<string[]>(String(row.preferred_localities_json), []),
      preferredBhk: safeJsonParse<number[]>(String(row.preferred_bhk_json), []),
      propertyTypes: safeJsonParse<PropertyType[]>(String(row.property_types_json), []),
      furnishing: row.furnishing,
      possessionPref: row.possession_pref,
      commuteHub: String(row.commute_hub),
      notes: String(row.notes ?? ""),
      updatedAt: String(row.updated_at),
    });
  }

  saveBuyerProfile(profile: BuyerProfile): BuyerProfile {
    const validated = BuyerProfileSchema.parse(profile);
    const updatedAt = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO user_profiles (
          id, display_name, goal, min_budget_inr, max_budget_inr,
          preferred_localities_json, preferred_bhk_json, property_types_json,
          furnishing, possession_pref, commute_hub, notes, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          display_name = excluded.display_name,
          goal = excluded.goal,
          min_budget_inr = excluded.min_budget_inr,
          max_budget_inr = excluded.max_budget_inr,
          preferred_localities_json = excluded.preferred_localities_json,
          preferred_bhk_json = excluded.preferred_bhk_json,
          property_types_json = excluded.property_types_json,
          furnishing = excluded.furnishing,
          possession_pref = excluded.possession_pref,
          commute_hub = excluded.commute_hub,
          notes = excluded.notes,
          updated_at = excluded.updated_at
      `)
      .run(
        validated.id,
        validated.displayName,
        validated.goal,
        validated.minBudgetInr,
        validated.maxBudgetInr,
        JSON.stringify(validated.preferredLocalities),
        JSON.stringify(validated.preferredBhk),
        JSON.stringify(validated.propertyTypes),
        validated.furnishing,
        validated.possessionPref,
        validated.commuteHub,
        validated.notes,
        updatedAt
      );
    return { ...validated, updatedAt };
  }

  listConversations(): ConversationSummary[] {
    const rows = this.db
      .prepare(`
        SELECT c.*, COUNT(m.id) AS message_count
        FROM conversations c
        LEFT JOIN messages m ON m.conversation_id = c.id
        GROUP BY c.id
        ORDER BY c.updated_at DESC
      `)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      lastInteractionId: r.last_interaction_id === null ? null : String(r.last_interaction_id),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      messageCount: Number(r.message_count ?? 0),
    }));
  }

  createConversation(title = "New Chat"): ConversationSummary {
    const id = `conv_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO conversations (id, title, last_interaction_id, created_at, updated_at) VALUES (?, ?, NULL, ?, ?)"
      )
      .run(id, title.slice(0, 80), now, now);
    return { id, title: title.slice(0, 80), lastInteractionId: null, createdAt: now, updatedAt: now, messageCount: 0 };
  }

  getConversation(id: string): ConversationSummary | null {
    const row = this.db
      .prepare(`
        SELECT c.*, COUNT(m.id) AS message_count
        FROM conversations c
        LEFT JOIN messages m ON m.conversation_id = c.id
        WHERE c.id = ?
        GROUP BY c.id
      `)
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      title: String(row.title),
      lastInteractionId: row.last_interaction_id === null ? null : String(row.last_interaction_id),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      messageCount: Number(row.message_count ?? 0),
    };
  }

  updateConversation(id: string, updates: { title?: string; lastInteractionId?: string | null }): void {
    const now = new Date().toISOString();
    if (updates.title !== undefined && updates.lastInteractionId !== undefined) {
      this.db
        .prepare("UPDATE conversations SET title = ?, last_interaction_id = ?, updated_at = ? WHERE id = ?")
        .run(updates.title.slice(0, 80), updates.lastInteractionId, now, id);
    } else if (updates.title !== undefined) {
      this.db
        .prepare("UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?")
        .run(updates.title.slice(0, 80), now, id);
    } else if (updates.lastInteractionId !== undefined) {
      this.db
        .prepare("UPDATE conversations SET last_interaction_id = ?, updated_at = ? WHERE id = ?")
        .run(updates.lastInteractionId, now, id);
    }
  }

  deleteConversation(id: string): boolean {
    const res = this.db.prepare("DELETE FROM conversations WHERE id = ?").run(id);
    return res.changes > 0;
  }

  appendMessage(msg: {
    conversationId: string;
    role: "user" | "assistant";
    content: string;
    groundingMode?: GroundingMode;
    citedPropertyIds?: string[];
    webCitations?: WebCitation[];
    toolTrace?: ToolTraceItem[];
  }): ChatMessage {
    const id = `msg_${randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    const groundingMode = msg.groundingMode ?? "dataset";
    const citedPropertyIds = msg.citedPropertyIds ?? [];
    const webCitations = msg.webCitations ?? [];
    const toolTrace = msg.toolTrace ?? [];

    this.db
      .prepare(`
        INSERT INTO messages (
          id, conversation_id, role, content, grounding_mode,
          cited_property_ids_json, web_citations_json, tool_trace_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        msg.conversationId,
        msg.role,
        msg.content,
        groundingMode,
        JSON.stringify(citedPropertyIds),
        JSON.stringify(webCitations),
        JSON.stringify(toolTrace),
        createdAt
      );

    this.db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(createdAt, msg.conversationId);

    return {
      id,
      conversationId: msg.conversationId,
      role: msg.role,
      content: msg.content,
      groundingMode,
      citedPropertyIds,
      webCitations,
      toolTrace,
      createdAt,
    };
  }

  getMessages(conversationId: string): ChatMessage[] {
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC")
      .all(conversationId) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const citedIds = safeJsonParse<string[]>(String(r.cited_property_ids_json ?? "[]"), []);
      return {
        id: String(r.id),
        conversationId: String(r.conversation_id),
        role: r.role as "user" | "assistant",
        content: String(r.content),
        groundingMode: r.grounding_mode as GroundingMode,
        citedPropertyIds: citedIds,
        citedProperties: citedIds.length > 0 ? this.getPropertiesByIds(citedIds) : [],
        webCitations: safeJsonParse<WebCitation[]>(String(r.web_citations_json ?? "[]"), []),
        toolTrace: safeJsonParse<ToolTraceItem[]>(String(r.tool_trace_json ?? "[]"), []),
        createdAt: String(r.created_at),
      };
    });
  }

  listSavedPropertyIds(): string[] {
    const rows = this.db
      .prepare("SELECT property_id FROM saved_properties ORDER BY created_at DESC")
      .all() as Array<{ property_id: string }>;
    return rows.map((r) => r.property_id);
  }

  listSavedProperties(): PropertyRecord[] {
    return this.getPropertiesByIds(this.listSavedPropertyIds());
  }

  saveProperty(propertyId: string, note = ""): void {
    this.db
      .prepare(`
        INSERT INTO saved_properties (property_id, note, created_at)
        VALUES (?, ?, ?)
        ON CONFLICT(property_id) DO UPDATE SET note = excluded.note
      `)
      .run(propertyId, note, new Date().toISOString());
  }

  unsaveProperty(propertyId: string): void {
    this.db.prepare("DELETE FROM saved_properties WHERE property_id = ?").run(propertyId);
  }

  close(): void {
    this.db.close();
  }
}

const STOP_WORDS = new Set([
  "in",
  "at",
  "of",
  "for",
  "to",
  "the",
  "and",
  "or",
  "with",
  "near",
  "under",
  "above",
  "me",
  "show",
  "find",
  "best",
  "good",
  "please",
  "want",
  "looking",
  "my",
  "is",
  "are",
]);

let singleton: AuraDatabase | null = null;

export function getDb(): AuraDatabase {
  if (!singleton) {
    const dbPath = process.env.DATABASE_PATH
      ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
      : path.resolve(process.cwd(), "data/aura-realty.db");
    singleton = new AuraDatabase(dbPath);
  }
  return singleton;
}
