import React from "react";
import { cn } from "@/lib/utils";

export function BrandIcon({ className, size = "md" }: { className?: string; size?: "sm" | "md" | "lg" }) {
  const dims = size === "sm" ? "h-8 w-8" : size === "lg" ? "h-11 w-11" : "h-9 w-9";
  const svgDims = size === "sm" ? "h-4 w-4" : size === "lg" ? "h-5 w-5" : "h-4.5 w-4.5";
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full border border-white/90 bg-gradient-to-br from-[#ece6ff] via-[#dfd4ff] to-[#c9d7ff] shadow-[0_6px_16px_-8px_rgba(91,72,184,0.45)]",
        dims,
        className
      )}
      aria-hidden="true"
    >
      {/* Geometric architectural house-A mark matching Aura AI mockup */}
      <svg viewBox="0 0 24 24" className={svgDims} fill="none">
        <path
          d="M5 10.5L12 4.5L19 10.5V19C19 19.5523 18.5523 20 18 20H14.2V13.8L10.4 16.4V20H6C5.44772 20 5 19.5523 5 19V10.5Z"
          fill="#6353B8"
          fillOpacity="0.92"
        />
        <path d="M12 4.5L19 10.5V19H14.2V9.8L12 7.8V4.5Z" fill="#2A2256" fillOpacity="0.88" />
      </svg>
    </div>
  );
}
