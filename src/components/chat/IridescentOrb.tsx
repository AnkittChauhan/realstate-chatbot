import React from "react";
import { cn } from "@/lib/utils";

export function IridescentOrb({ className }: { className?: string }) {
  return (
    <div
      className={cn("relative h-24 w-24 shrink-0 md:h-28 md:w-28 lg:h-32 lg:w-32", className)}
      aria-hidden="true"
    >
      {/* Soft ambient halo */}
      <div className="absolute -inset-4 rounded-full bg-gradient-to-tr from-[#a5f3fc]/40 via-[#e9d5ff]/45 to-[#fbcfe8]/40 blur-2xl" />
      {/* Translucent iridescent sphere */}
      <div className="aura-orb relative h-full w-full overflow-hidden rounded-full border border-white/80">
        {/* Internal caustic ribbon */}
        <div className="absolute -bottom-3 -left-2 h-3/4 w-3/4 rounded-full bg-gradient-to-tr from-cyan-300/65 via-sky-200/20 to-transparent blur-md" />
        <div className="absolute -right-2 top-1 h-2/3 w-2/3 rounded-full bg-gradient-to-bl from-fuchsia-300/60 via-violet-300/25 to-transparent blur-md" />
        <div className="absolute left-[18%] top-[14%] h-4 w-8 -rotate-25 rounded-full bg-white/85 blur-[2px]" />
        <div className="absolute left-[16%] top-[30%] h-2 w-2 rounded-full bg-white/90" />
      </div>
    </div>
  );
}
