"use client";

import React, { useMemo, useState } from "react";
import { Building2, Calculator, ExternalLink, MapPin, ShieldCheck } from "lucide-react";
import {
  PropertyRecord,
  formatAreaSqft,
  formatFurnishing,
  formatPossession,
  formatPropertyType,
  getDataSourceLabel,
} from "@/lib/schema/property";

export function PropertySpecsView({ property }: { property: PropertyRecord | null }) {
  const [downPct, setDownPct] = useState(20);
  const [rate, setRate] = useState(8.75);
  const [tenure, setTenure] = useState(20);

  const emi = useMemo(() => {
    if (!property || property.listingType !== "sale" || !property.priceInr) return null;
    const principal = property.priceInr * (1 - downPct / 100);
    const r = rate / 12 / 100;
    const n = tenure * 12;
    const monthly = (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
    return Math.round(monthly);
  }, [property, downPct, rate, tenure]);

  if (!property) {
    return (
      <div className="flex h-full flex-col items-center justify-center rounded-[20px] bg-white/55 p-6 text-center">
        <Building2 className="h-8 w-8 text-[#9a93bf]" />
        <p className="mt-3 text-sm font-semibold text-[#1b1734]">No listing selected</p>
        <p className="mt-1 max-w-[230px] text-xs text-[#6f698f]">
          Ask Aura AI for Gurgaon properties and click any result card to inspect its full specs and EMI estimate.
        </p>
      </div>
    );
  }

  const rows: Array<[string, string]> = [
    ["Configuration", property.bhk ? `${property.bhk} BHK ${formatPropertyType(property.propertyType)}` : formatPropertyType(property.propertyType)],
    ["Carpet / Plot Area", formatAreaSqft(property.carpetAreaSqft)],
    ["Super Area", formatAreaSqft(property.superAreaSqft)],
    ["Price / sq ft", property.pricePerSqft ? `₹${property.pricePerSqft.toLocaleString("en-IN")}` : "N/A"],
    ["Possession", property.possessionDate ? `${formatPossession(property.possessionStatus)} (${property.possessionDate})` : formatPossession(property.possessionStatus)],
    ["Furnishing", formatFurnishing(property.furnishing)],
    property.propertyType === "plot"
      ? ["Open Sides", property.openSides !== null ? `${property.openSides} Side${property.openSides === 1 ? "" : "s"}` : "N/A"]
      : ["Floor", property.floorNumber !== null ? `${property.floorNumber}${property.totalFloors ? ` of ${property.totalFloors}` : ""}` : "N/A"],
    property.propertyType === "plot"
      ? ["Floors Allowed", property.floorsAllowed !== null ? `${property.floorsAllowed}` : "N/A"]
      : ["Facing", property.facing ?? "N/A"],
    ["Parking", property.parking ?? "N/A"],
    ["Society / Builder", property.projectName ?? property.builderName ?? "N/A"],
  ];

  const hasOutlierFlag = property.dataQualityFlags.includes("price_outlier_review");
  const is2023Snapshot = property.datasetYear === 2023 || property.dataSource === "99acres_2023_csv";
  const ratingEntries = Object.entries(property.ratingSummary ?? {});

  return (
    <div className="aura-scroll flex h-full flex-col gap-3 overflow-y-auto pr-0.5">
      <div className="rounded-2xl border border-white/90 bg-white/80 p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-[#efeaff] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#5c46c9]">
                {property.listingType}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                {getDataSourceLabel(property.dataSource)}
              </span>
            </div>
            <h3 className="mt-1.5 text-[14px] font-bold leading-snug text-[#1b1734]">
              {property.title}
            </h3>
            <p className="mt-1 flex items-center gap-1 text-[11.5px] text-[#635e80]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#7c6ae6]" />
              {Array.from(
                new Map(
                  [property.projectName, property.locality, property.sector]
                    .filter((s): s is string => Boolean(s && s.trim()))
                    .map((s) => [s.toLowerCase().trim(), s.trim()])
                ).values()
              ).join(" · ")}
            </p>
          </div>
          <p className="shrink-0 text-[15px] font-extrabold text-[#1b1734]">
            {property.priceDisplay}
          </p>
        </div>

        {is2023Snapshot && (
          <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50/90 px-2.5 py-1.5 text-[10.5px] font-medium text-amber-800">
            Historical 2023 snapshot price — use the Globe (Web) toggle in chat for current market rates.
          </p>
        )}

        {hasOutlierFlag && (
          <p className="mt-1.5 rounded-xl border border-rose-200 bg-rose-50/90 px-2.5 py-1.5 text-[10.5px] font-medium text-rose-700">
            Flagged as a possible ₹/sq.ft. outlier in raw CSV data — excluded from locality medians.
          </p>
        )}

        {property.highlights && (
          <p className="mt-2.5 rounded-xl bg-[#f7f4ff] px-3 py-2 text-[11.5px] font-medium text-[#443b70]">
            {property.highlights}
          </p>
        )}
      </div>

      {ratingEntries.length > 0 && (
        <div className="flex flex-wrap gap-1.5 rounded-2xl border border-white/90 bg-white/75 p-2.5">
          {ratingEntries.map(([label, score]) => (
            <span
              key={label}
              className="rounded-full border border-[#e7e1fb] bg-[#faf8ff] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#4c3aa6]"
            >
              {label}: {score}
            </span>
          ))}
        </div>
      )}

      {/* Key Specs grid */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/90 bg-white/75 p-3">
        {rows.map(([label, val]) => (
          <div key={label} className="rounded-xl bg-white/70 px-2.5 py-1.5">
            <p className="text-[10px] font-medium uppercase tracking-wide text-[#847ea2]">{label}</p>
            <p className="truncate text-[11.5px] font-semibold text-[#1b1734]">{val}</p>
          </div>
        ))}
      </div>

      {/* Inline EMI estimator for Sale listings */}
      {emi !== null && (
        <div className="rounded-2xl border border-white/90 bg-white/80 p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#1b1734]">
              <Calculator className="h-3.5 w-3.5 text-[#7c6ae6]" />
              Quick EMI Estimator
            </span>
            <span className="text-[13px] font-bold text-[#5a46c8]">
              ₹{emi.toLocaleString("en-IN")}/mo
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2 text-[10.5px]">
            <label className="space-y-1">
              <span className="text-[#6f698f]">Down {downPct}%</span>
              <input
                type="range"
                min={10}
                max={60}
                value={downPct}
                onChange={(e) => setDownPct(Number(e.target.value))}
                className="w-full accent-[#7c6ae6]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#6f698f]">Rate {rate}%</span>
              <input
                type="range"
                min={7}
                max={12}
                step={0.25}
                value={rate}
                onChange={(e) => setRate(Number(e.target.value))}
                className="w-full accent-[#7c6ae6]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#6f698f]">{tenure} yrs</span>
              <input
                type="range"
                min={5}
                max={30}
                value={tenure}
                onChange={(e) => setTenure(Number(e.target.value))}
                className="w-full accent-[#7c6ae6]"
              />
            </label>
          </div>
        </div>
      )}

      {/* Amenities */}
      {property.amenities.length > 0 && (
        <div className="rounded-2xl border border-white/90 bg-white/75 p-3">
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#807a9c]">Amenities</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {property.amenities
              .flatMap((a) => a.split(",").map((part) => part.trim()))
              .filter(Boolean)
              .map((amenity, idx) => (
                <span
                  key={`${amenity}-${idx}`}
                  className="rounded-full border border-[#ebe6fb] bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-[#4a436e]"
                >
                  {amenity}
                </span>
              ))}
          </div>
        </div>
      )}

      {/* Description + Provenance */}
      <div className="rounded-2xl border border-white/90 bg-white/75 p-3 text-[11.5px] leading-relaxed text-[#4f496c]">
        {property.description && <p>{property.description}</p>}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#eeeafd] pt-2 text-[10.5px] text-[#787296]">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-3 w-3 text-[#7c6ae6]" />
            {property.reraId ? `RERA: ${property.reraId}` : `Source: ${getDataSourceLabel(property.dataSource)}`}
          </span>
          {property.sourceUrl && (
            <a
              href={property.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#5c46c9] hover:underline"
            >
              Source link <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
