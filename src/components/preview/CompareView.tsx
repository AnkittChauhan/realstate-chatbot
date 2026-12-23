"use client";

import React from "react";
import { Scale, X } from "lucide-react";
import {
  PropertyRecord,
  formatAreaSqft,
  formatPossession,
  getDataSourceLabel,
} from "@/lib/schema/property";

interface CompareViewProps {
  items: PropertyRecord[];
  onRemove: (id: string) => void;
  onSelect: (property: PropertyRecord) => void;
}

export function CompareView({ items, onRemove, onSelect }: CompareViewProps) {
  if (items.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center rounded-[20px] bg-white/55 p-6 text-center">
        <Scale className="h-8 w-8 text-[#9a93bf]" />
        <p className="mt-3 text-sm font-semibold text-[#1b1734]">Pin properties to compare</p>
        <p className="mt-1 max-w-[230px] text-xs text-[#6f698f]">
          Click the <strong>+ Compare</strong> pill on up to 3 listing cards inside the chat to evaluate them side by side.
        </p>
      </div>
    );
  }

  const minPrice = Math.min(...items.map((p) => p.priceInr ?? Infinity));
  const minPsf = Math.min(...items.map((p) => p.pricePerSqft ?? Infinity));

  return (
    <div className="aura-scroll flex h-full flex-col gap-2.5 overflow-y-auto pr-0.5">
      {items.map((prop) => {
        const isLowest = prop.priceInr !== null && prop.priceInr === minPrice && items.length > 1;
        const isBestPsf = prop.pricePerSqft !== null && prop.pricePerSqft === minPsf && items.length > 1;
        return (
          <div
            key={prop.id}
            className="rounded-2xl border border-white/90 bg-white/82 p-3 shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => onSelect(prop)}
                className="min-w-0 text-left hover:opacity-80"
              >
                <p className="truncate text-[12.5px] font-bold text-[#1b1734]">{prop.title}</p>
                <p className="text-[11px] text-[#6d678c]">
                  {prop.locality} · {getDataSourceLabel(prop.dataSource)}
                </p>
              </button>
              <button
                type="button"
                onClick={() => onRemove(prop.id)}
                aria-label={`Remove ${prop.title}`}
                className="rounded-full p-1 text-[#827ca0] hover:bg-slate-100 hover:text-rose-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-2 grid grid-cols-3 gap-1.5 text-[10.5px]">
              <div className="rounded-lg bg-[#f6f4ff] p-1.5">
                <span className="block text-[#7c7698]">Price</span>
                <span className="font-bold text-[#1b1734]">{prop.priceDisplay}</span>
                {isLowest && <span className="block text-[9px] font-semibold text-emerald-600">Lowest</span>}
              </div>
              <div className="rounded-lg bg-[#f6f4ff] p-1.5">
                <span className="block text-[#7c7698]">₹ / sq ft</span>
                <span className="font-bold text-[#1b1734]">
                  {prop.pricePerSqft ? `₹${prop.pricePerSqft.toLocaleString("en-IN")}` : "N/A"}
                </span>
                {isBestPsf && <span className="block text-[9px] font-semibold text-emerald-600">Best Value</span>}
              </div>
              <div className="rounded-lg bg-[#f6f4ff] p-1.5">
                <span className="block text-[#7c7698]">Area</span>
                <span className="font-bold text-[#1b1734]">
                  {formatAreaSqft(prop.carpetAreaSqft ?? prop.superAreaSqft).replace(" sq ft", "")}
                </span>
              </div>
            </div>

            <p className="mt-1.5 text-[10.5px] text-[#6d678c]">
              {prop.bhk ? `${prop.bhk} BHK` : prop.propertyType} · {formatPossession(prop.possessionStatus)}
            </p>
          </div>
        );
      })}
    </div>
  );
}
