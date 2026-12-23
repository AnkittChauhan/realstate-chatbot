"use client";

import React, { useRef, useState } from "react";
import {
  Check,
  Download,
  FileText,
  Maximize2,
  Minimize2,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  ZoomIn,
} from "lucide-react";
import {
  ArchitecturalModel3D,
  ArchitecturalModelHandle,
} from "@/components/preview/ArchitecturalModel3D";
import { CompareView } from "@/components/preview/CompareView";
import { PropertySpecsView } from "@/components/preview/PropertySpecsView";
import { PropertyRecord, formatPropertyType } from "@/lib/schema/property";
import { cn } from "@/lib/utils";

export type PreviewTab = "3d" | "specs" | "compare";

interface PreviewPanelProps {
  property: PropertyRecord | null;
  activeTab: PreviewTab;
  onTabChange: (tab: PreviewTab) => void;
  compareItems: PropertyRecord[];
  onRemoveCompare: (id: string) => void;
  onSelectProperty: (property: PropertyRecord) => void;
}

export function PreviewPanel({
  property,
  activeTab,
  onTabChange,
  compareItems,
  onRemoveCompare,
  onSelectProperty,
}: PreviewPanelProps) {
  const modelRef = useRef<ArchitecturalModelHandle | null>(null);
  const [wireframe, setWireframe] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleDownload = () => {
    if (activeTab === "3d") {
      const obj = modelRef.current?.exportObj();
      if (!obj) return;
      const blob = new Blob([obj], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${property?.id ?? "aura-model"}.obj`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    if (!property) return;
    const blob = new Blob([JSON.stringify(property, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${property.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleShare = async () => {
    const text = property
      ? `${property.title} — ${property.priceDisplay} (${property.locality}, Gurgaon)${
          property.sourceUrl ? `\n${property.sourceUrl}` : ""
        }`
      : "Aura AI — Gurgaon Real Estate Advisor";
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in some headless contexts
    }
  };

  const headerTitle =
    activeTab === "3d"
      ? "3D Model Preview"
      : activeTab === "specs"
        ? "Property Specs"
        : `Compare (${compareItems.length}/3)`;

  const headerSubtitle = property
    ? `${property.locality} • ${formatPropertyType(property.propertyType)} • Interactive 3D`
    : "Architectural Model Avatar • Interactive 3D";

  const panelBody = (
    <section className="glass-panel flex h-full w-full flex-col rounded-[26px] p-4">
      {/* Header matching Aura AI mockup */}
      <div className="flex items-start justify-between gap-2 px-1">
        <div className="min-w-0">
          <h2 className="truncate text-[14.5px] font-bold text-[#1b1734]">{headerTitle}</h2>
          <p className="truncate text-[10.5px] text-[#787296]">{headerSubtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 text-[#5e5a78]">
          <button
            type="button"
            onClick={() => modelRef.current?.resetCamera()}
            title="Reset 3D view"
            aria-label="Reset 3D view"
            className="rounded-lg p-1.5 transition-colors hover:bg-white/75 hover:text-[#1b1734]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => modelRef.current?.zoomIn()}
            title="Zoom in"
            aria-label="Zoom in"
            className="rounded-lg p-1.5 transition-colors hover:bg-white/75 hover:text-[#1b1734]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? "Exit fullscreen" : "Expand preview"}
            aria-label={expanded ? "Exit fullscreen" : "Expand preview"}
            className="rounded-lg p-1.5 transition-colors hover:bg-white/75 hover:text-[#1b1734]"
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setWireframe((v) => !v)}
            title="Toggle 3D wireframe"
            aria-label="Toggle wireframe"
            className={cn(
              "rounded-lg p-1.5 transition-colors",
              wireframe
                ? "bg-[#ebe6ff] text-[#5c46c9]"
                : "hover:bg-white/75 hover:text-[#1b1734]"
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Subtle tab pill switcher */}
      <div className="mt-3 flex rounded-full border border-white/80 bg-white/55 p-0.5 text-[11px] font-semibold">
        {(
          [
            { id: "3d", label: "3D Model" },
            { id: "specs", label: "Specs" },
            { id: "compare", label: `Compare${compareItems.length ? ` (${compareItems.length})` : ""}` },
          ] as Array<{ id: PreviewTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            className={cn(
              "flex-1 rounded-full py-1.5 transition-all",
              activeTab === tab.id
                ? "bg-white text-[#1b1734] shadow-sm"
                : "text-[#6f698f] hover:text-[#1b1734]"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Canvas / Specs / Compare Content */}
      <div className="mt-3 min-h-0 flex-1">
        {activeTab === "3d" && (
          <ArchitecturalModel3D
            property={property}
            wireframe={wireframe}
            onToggleWireframe={() => setWireframe((v) => !v)}
            modelRef={modelRef}
          />
        )}
        {activeTab === "specs" && <PropertySpecsView property={property} />}
        {activeTab === "compare" && (
          <CompareView
            items={compareItems}
            onRemove={onRemoveCompare}
            onSelect={(p) => {
              onSelectProperty(p);
              onTabChange("specs");
            }}
          />
        )}
      </div>

      {/* Footer action bar matching Aura AI mockup */}
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={handleDownload}
          className="flex items-center justify-center gap-1 rounded-xl border border-white/90 bg-white/80 px-2 py-2 text-[10.5px] font-semibold text-[#1b1734] shadow-sm transition-colors hover:bg-white"
        >
          <Download className="h-3 w-3 shrink-0" />
          <span className="truncate">{activeTab === "3d" ? "OBJ" : "JSON"}</span>
        </button>
        <button
          type="button"
          onClick={() => onTabChange(activeTab === "specs" ? "3d" : "specs")}
          className="flex items-center justify-center gap-1 rounded-xl border border-white/90 bg-white/80 px-2 py-2 text-[10.5px] font-semibold text-[#1b1734] shadow-sm transition-colors hover:bg-white"
        >
          <FileText className="h-3 w-3 shrink-0" />
          <span className="truncate">{activeTab === "specs" ? "View 3D" : "View Specs"}</span>
        </button>
        <button
          type="button"
          onClick={handleShare}
          className="flex items-center justify-center gap-1 rounded-xl border border-white/90 bg-white/80 px-2 py-2 text-[10.5px] font-semibold text-[#1b1734] shadow-sm transition-colors hover:bg-white"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 shrink-0 text-emerald-600" />
              <span className="truncate text-emerald-700">Copied</span>
            </>
          ) : (
            <>
              <Share2 className="h-3 w-3 shrink-0" />
              <span className="truncate">Share</span>
            </>
          )}
        </button>
      </div>
    </section>
  );

  if (expanded) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1b1734]/25 p-4 backdrop-blur-md">
        <div className="h-[90vh] w-full max-w-4xl">{panelBody}</div>
      </div>
    );
  }

  return panelBody;
}
