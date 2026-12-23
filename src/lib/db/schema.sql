CREATE TABLE IF NOT EXISTS properties (
  id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  price_inr INTEGER,
  price_display TEXT NOT NULL,
  listing_type TEXT NOT NULL CHECK (listing_type IN ('sale', 'rent')),
  property_type TEXT NOT NULL,
  bhk INTEGER,
  bathrooms INTEGER,
  balconies INTEGER,
  carpet_area_sqft REAL,
  super_area_sqft REAL,
  price_per_sqft REAL,
  city TEXT NOT NULL DEFAULT 'Gurgaon',
  locality TEXT NOT NULL,
  sector TEXT,
  project_name TEXT,
  builder_name TEXT,
  rera_id TEXT,
  furnishing TEXT NOT NULL DEFAULT 'unknown',
  possession_status TEXT NOT NULL DEFAULT 'unknown',
  possession_date TEXT,
  floor_number INTEGER,
  total_floors INTEGER,
  facing TEXT,
  parking TEXT,
  amenities_json TEXT NOT NULL DEFAULT '[]',
  highlights TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  image_urls_json TEXT NOT NULL DEFAULT '[]',
  posted_by TEXT NOT NULL DEFAULT 'unknown',
  data_source TEXT NOT NULL,
  source_url TEXT,
  dataset_year INTEGER,
  external_id TEXT,
  additional_rooms_json TEXT NOT NULL DEFAULT '[]',
  nearby_locations_json TEXT NOT NULL DEFAULT '[]',
  furnish_items_json TEXT NOT NULL DEFAULT '[]',
  rating_summary_json TEXT NOT NULL DEFAULT '{}',
  open_sides INTEGER,
  floors_allowed INTEGER,
  quality_flags_json TEXT NOT NULL DEFAULT '[]',
  imported_at TEXT NOT NULL,
  is_stale INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_properties_filter
  ON properties (listing_type, property_type, bhk, price_inr, possession_status);
CREATE INDEX IF NOT EXISTS idx_properties_locality
  ON properties (locality, sector);
CREATE INDEX IF NOT EXISTS idx_properties_source
  ON properties (data_source);
CREATE INDEX IF NOT EXISTS idx_properties_project
  ON properties (project_name);

CREATE VIRTUAL TABLE IF NOT EXISTS properties_fts USING fts5(
  title,
  locality,
  sector,
  project_name,
  builder_name,
  amenities_text,
  highlights,
  description,
  content='properties',
  content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS properties_ai AFTER INSERT ON properties BEGIN
  INSERT INTO properties_fts(
    rowid, title, locality, sector, project_name, builder_name, amenities_text, highlights, description
  ) VALUES (
    new.rowid,
    new.title,
    new.locality,
    COALESCE(new.sector, ''),
    COALESCE(new.project_name, ''),
    COALESCE(new.builder_name, ''),
    new.amenities_json,
    new.highlights,
    new.description
  );
END;

CREATE TRIGGER IF NOT EXISTS properties_ad AFTER DELETE ON properties BEGIN
  INSERT INTO properties_fts(
    properties_fts, rowid, title, locality, sector, project_name, builder_name, amenities_text, highlights, description
  ) VALUES (
    'delete',
    old.rowid,
    old.title,
    old.locality,
    COALESCE(old.sector, ''),
    COALESCE(old.project_name, ''),
    COALESCE(old.builder_name, ''),
    old.amenities_json,
    old.highlights,
    old.description
  );
END;

CREATE TRIGGER IF NOT EXISTS properties_au AFTER UPDATE ON properties BEGIN
  INSERT INTO properties_fts(
    properties_fts, rowid, title, locality, sector, project_name, builder_name, amenities_text, highlights, description
  ) VALUES (
    'delete',
    old.rowid,
    old.title,
    old.locality,
    COALESCE(old.sector, ''),
    COALESCE(old.project_name, ''),
    COALESCE(old.builder_name, ''),
    old.amenities_json,
    old.highlights,
    old.description
  );
  INSERT INTO properties_fts(
    rowid, title, locality, sector, project_name, builder_name, amenities_text, highlights, description
  ) VALUES (
    new.rowid,
    new.title,
    new.locality,
    COALESCE(new.sector, ''),
    COALESCE(new.project_name, ''),
    COALESCE(new.builder_name, ''),
    new.amenities_json,
    new.highlights,
    new.description
  );
END;

CREATE TABLE IF NOT EXISTS societies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  sub_name TEXT NOT NULL DEFAULT '',
  locality TEXT NOT NULL,
  nearby_locations_json TEXT NOT NULL DEFAULT '[]',
  location_advantages_json TEXT NOT NULL DEFAULT '{}',
  price_details_json TEXT NOT NULL DEFAULT '{}',
  top_facilities_json TEXT NOT NULL DEFAULT '[]',
  source_url TEXT,
  data_source TEXT NOT NULL,
  dataset_year INTEGER,
  imported_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_societies_locality ON societies (locality);

CREATE TABLE IF NOT EXISTS property_embeddings (
  property_id TEXT PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  vector_blob BLOB NOT NULL,
  text_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ingestion_runs (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  status TEXT NOT NULL,
  inserted_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  error_summary TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_profiles (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT 'Alex Rivera',
  goal TEXT NOT NULL DEFAULT 'buy',
  min_budget_inr INTEGER,
  max_budget_inr INTEGER,
  preferred_localities_json TEXT NOT NULL DEFAULT '[]',
  preferred_bhk_json TEXT NOT NULL DEFAULT '[]',
  property_types_json TEXT NOT NULL DEFAULT '[]',
  furnishing TEXT NOT NULL DEFAULT 'unknown',
  possession_pref TEXT NOT NULL DEFAULT 'ready_to_move',
  commute_hub TEXT NOT NULL DEFAULT 'Cyber City, DLF Phase 2',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  last_interaction_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  grounding_mode TEXT NOT NULL DEFAULT 'dataset',
  cited_property_ids_json TEXT NOT NULL DEFAULT '[]',
  web_citations_json TEXT NOT NULL DEFAULT '[]',
  tool_trace_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation
  ON messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS saved_properties (
  property_id TEXT PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
