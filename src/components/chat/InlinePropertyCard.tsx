"use client";

import React from "react";
import { Bookmark, Building2, Check, MapPin, Plus } from "lucide-react";
import {
  PropertyRecord,
  formatAreaSqft,
  formatPossession,
  getDataSourceLabel,
} from "@/lib/schema/property";
import { cn } from "@/lib/utils";

interface InlinePropertyCardProps {
  property: PropertyRecord;
  isSelected: boolean;
  isSaved: boolean;
  isCompared: boolean;
  onSelect: (property: PropertyRecord) => void;
  onToggleSave: (propertyId: string) => void;
  onToggleCompare: (property: PropertyRecord) => void;
}

export function InlinePropertyCard({
  property,
  isSelected,
  isSaved,
  isCompared,
  onSelect,
  onToggleSave,
  onToggleCompare,
}: InlinePropertyCardProps) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(property)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(property);
        }
      }}
      className={cn(
        "group relative flex cursor-pointer flex-col gap-1.5 rounded-2xl border p-3 text-left transition-all",
        isSelected
          ? "border-[#7c6ae6]/55 bg-white shadow-[0_10px_24px_-12px_rgba(124,106,230,0.45)] ring-1 ring-[#7c6ae6]/25"
          : "border-white/90 bg-white/80 hover:border-[#cfc4ff] hover:bg-white"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <span className="shrink-0 whitespace-nowrap rounded-full bg-[#f0ecff] px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-[#5d4cb7]">
            {property.listingType === "rent" ? "Rent" : "Sale"}
          </span>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100/90 px-2 py-0.5 text-[9.5px] font-medium text-slate-600">
            {getDataSourceLabel(property.dataSource)}
          </span>
        </div>
        <span className="shrink-0 whitespace-nowrap text-[12px] font-bold text-[#1b1734]">
          {property.priceDisplay === "Price on Request" ? "On Request" : property.priceDisplay}
        </span>
      </div>

      <h4 className="line-clamp-2 text-[12.5px] font-semibold leading-snug text-[#1b1734]">
        {property.title}
      </h4>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#5e5a78]">
        <span className="inline-flex items-center gap-1">
          <MapPin className="h-3 w-3 text-[#7c6ae6]" />
          {property.locality}
        </span>
        <span className="inline-flex items-center gap-1">
          <Building2 className="h-3 w-3 text-[#7c6ae6]" />
          {property.propertyType === "plot"
            ? "Plot"
            : property.bhk
              ? `${property.bhk} BHK`
              : property.propertyType.replace("_", " ")}
        </span>
        <span>{formatAreaSqft(property.carpetAreaSqft ?? property.superAreaSqft)}</span>
      </div>

      <div className="mt-0.5 flex items-center justify-between gap-2 border-t border-[#eeeafd] pt-1.5">
        <span className="text-[10.5px] font-medium text-[#726d8d]">
          {formatPossession(property.possessionStatus)}
          {property.pricePerSqft
            ? ` · ₹${property.pricePerSqft.toLocaleString("en-IN")}/sq ft`
            : ""}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCompare(property);
            }}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors",
              isCompared
                ? "border-[#7c6ae6] bg-[#7c6ae6] text-white"
                : "border-[#ded8f7] bg-white/90 text-[#4f4875] hover:border-[#b7a8f2]"
            )}
            title="Pin to Compare tab"
          >
            {isCompared ? <Check className="h-2.5 w-2.5" /> : <Plus className="h-2.5 w-2.5" />}
            Compare
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSave(property.id);
            }}
            aria-label={isSaved ? "Remove bookmark" : "Bookmark property"}
            className={cn(
              "rounded-full p-1 transition-colors",
              isSaved
                ? "bg-[#ede8ff] text-[#6a54d6]"
                : "text-[#7a7596] hover:bg-[#f2effd] hover:text-[#5d4cb7]"
            )}
          >
            <Bookmark className="h-3.5 w-3.5" fill={isSaved ? "currentColor" : "none"} />
          </button>
        </div>
      </div>
    </div>
  );
}
