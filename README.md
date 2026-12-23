# Aura AI — Gurgaon Real Estate Chatbot

A personalized Gurgaon residential real estate chatbot inspired by a pastel glassmorphic 3-column advisor UI, grounded strictly in locally ingested Gurgaon listing datasets (2023 99Acres CSVs + pluggable CSV/JSON/JSONL imports) and powered by the Gemini Interactions API (`@google/genai`).

## Features

- **Zero-Hallucination Grounding:** Every property price, area, locality, BHK, rating, and society distance comes from local SQLite (`better-sqlite3` + FTS5 BM25 + optional `gemini-embedding-001` cosine search with RRF fusion and buyer profile boost).
- **99Acres 2023 Multi-CSV Adapter (`pnpm ingest --99acres`):**
  - Loads `flats.csv` (apartments), `independent-house.csv` (houses/villas), `residential-land.csv` (plots), and `apartments.csv` (247 society enrichment profiles with nearby distances & facilities).
  - Automatically skips `real_estate_data.csv` (verified duplicate of `apartments.csv`).
  - Safe zero-`eval` Python-literal parser for lists/dicts, `'No ...'` furnishing filter, non-Gurgaon city filter, and `₹/sq.ft.` outlier flagging.
- **Gemini API Integration (`@google/genai` >= 3.8.0):**
  - Uses the current Interactions API (`gemini-helium`) with SSE streaming, `previous_interaction_id`, function calling (`search_properties`, `get_society_insights`, `get_property_details`, `compare_properties`, `calculate_emi_and_yield`, `get_locality_stats`, `update_buyer_preferences`), optional `google_search` grounding toggle (Globe icon), and image attachments.
  - Works immediately even without a key in deterministic **Dataset Search Mode**.
- **Interactive 3D Preview Panel (Three.js):**
  - Automatically adapts between **tower** (apartments/penthouses), **house** (villas/builder floors), and **plot** (boundary walls, road frontage, buildable envelope) monochrome architectural models with OrbitControls, wireframe toggle, and real `.obj` export.
  - Includes **Specs** (with inline EMI sliders, ratings, and 2023 snapshot notice) and **Compare** (side-by-side matrix for up to 3 listings).

## Setup

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Configure environment variables (kept strictly server-side, never committed):
   ```bash
   cp .env.example .env.local
   # Add your GEMINI_API_KEY in .env.local
   ```
3. Place your local educational Gurgaon CSVs in `data/` (these are `.gitignore`d per `data/LICENSE.txt` and never pushed to Git):
   - `data/flats.csv`
   - `data/independent-house.csv`
   - `data/residential-land.csv`
   - `data/apartments.csv`
4. Ingest data into SQLite:
   ```bash
   pnpm ingest --99acres          # Load real 2023 99Acres Gurgaon CSVs
   # Optional: load sample rentals/demo listings (sale-only CSVs have 0 rentals)
   pnpm ingest --seed
   # Optional: generate Gemini vector embeddings in batches
   pnpm ingest --embed --limit 200
   ```
5. Run the app:
   ```bash
   pnpm dev
   ```

## Scripts

```bash
pnpm test        # Run Vitest unit & integration tests
pnpm typecheck   # TypeScript verification
pnpm build       # Production Next.js build
```

> **Known Tooling Note:** `pnpm add -D typescript` installed TypeScript `7.1.2`, while `typescript-eslint@8.77.0` currently supports TypeScript `5.x`/`6.x`. Run `pnpm typecheck` and `pnpm build` for type safety until `typescript-eslint` supports TS 7.

## Data License & Scraping Notice

- The local 99Acres 2023 CSVs are educational/non-commercial (`data/LICENSE.txt`) and must not be redistributed or pushed to public repositories.
- Automated bypassing of CAPTCHAs/anti-bot controls on MagicBricks or other portals is intentionally excluded. Use CSV/JSON/JSONL imports or the optional `robots.txt`-compliant single-URL collector (`ENABLE_AUTHORIZED_URL_FETCH=true`).
