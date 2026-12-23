import { DataSource, ListingType, PropertyInput } from "@/lib/schema/property";
import { ColumnMapping } from "@/lib/ingestion/normalizer";

export interface IngestionBatch {
  source: DataSource | string;
  status: "success" | "partial" | "failed" | "blocked";
  items: PropertyInput[];
  skipped: number;
  errors: string[];
}

export interface FileImportOptions {
  content: string;
  fileName: string;
  format?: "csv" | "json" | "jsonl";
  defaultListingType?: ListingType;
  customMapping?: ColumnMapping;
}

export interface PropertyDataSource<TOptions = unknown> {
  readonly name: string;
  ingest(options: TOptions): Promise<IngestionBatch>;
}

export const SAMPLE_CSV_TEMPLATE = `title,price,listing_type,property_type,bhk,bathrooms,carpet_area_sqft,locality,project_name,builder_name,furnishing,possession_status,floor,amenities,highlights,url
"3 BHK Luxury Apartment in Sector 65","₹2.95 Cr",sale,apartment,3,3,1820,"Sector 65","M3M Golfestate","M3M India",semi_furnished,ready_to_move,"14 out of 32","Pool,Gym,Clubhouse,Power Backup,Lift,Security","Golf course facing corner unit near Golf Course Extension Road",""
"2 BHK Modern Flat for Rent in Sector 56","₹48,000/mo",rent,apartment,2,2,1180,"Sector 56","Kendriya Vihar","CGEWHO",fully_furnished,ready_to_move,"5 out of 12","Lift,Security,Park,Power Backup","Walkable to Sector 55-56 Rapid Metro station",""
`;
