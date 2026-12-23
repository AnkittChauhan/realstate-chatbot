"use client";

import React from "react";
import { Database, ExternalLink, Globe, Sparkles } from "lucide-react";
import { BrandIcon } from "@/components/ui/BrandIcon";
import { SimpleMarkdown } from "@/components/chat/SimpleMarkdown";
import { InlinePropertyCard } from "@/components/chat/InlinePropertyCard";
import { ChatMessage, GroundingMode, PropertyRecord } from "@/lib/schema/property";

interface MessageBubbleProps {
  message: ChatMessage;
  selectedPropertyId: string | null;
  savedIds: Set<string>;
  comparedIds: Set<string>;
  onSelectProperty: (property: PropertyRecord) => void;
  onToggleSave: (propertyId: string) => void;
  onToggleCompare: (property: PropertyRecord) => void;
}

function GroundingBadge({ mode, count }: { mode: GroundingMode; count: number }) {
  if (mode === "dataset") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#efeaff] px-2 py-0.5 text-[10px] font-semibold text-[#5a45c2]">
        <Database className="h-2.5 w-2.5" />
        Dataset Match{count > 0 ? ` · ${count}` : ""}
      </span>
    );
  }
  if (mode === "web") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100/90 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
        <Globe className="h-2.5 w-2.5" />
        Web Grounded
      </span>
    );
  }
  if (mode === "mixed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100/90 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
        <Sparkles className="h-2.5 w-2.5" />
        Dataset + Web
      </span>
    );
  }
  if (mode === "fallback") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/90 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
        <Database className="h-2.5 w-2.5" />
        Dataset Search Mode
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100/90 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
      <Sparkles className="h-2.5 w-2.5" />
      General Advisory
    </span>
  );
}

export function MessageBubble({
  message,
  selectedPropertyId,
  savedIds,
  comparedIds,
  onSelectProperty,
  onToggleSave,
  onToggleCompare,
}: MessageBubbleProps) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[78%] rounded-[20px] rounded-tr-md border border-white/90 bg-white/86 px-4 py-3 text-[13.5px] leading-relaxed text-[#1b1734] shadow-[0_10px_24px_-16px_rgba(48,36,99,0.22)]">
          {message.imagePreview && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={message.imagePreview}
              alt="Attached reference"
              className="mb-2 max-h-40 rounded-xl object-cover"
            />
          )}
          <p className="whitespace-pre-wrap">{message.content}</p>
        </div>
      </div>
    );
  }

  const properties = message.citedProperties ?? [];

  return (
    <div className="flex items-start gap-3">
      <BrandIcon size="sm" className="mt-1" />
      <div className="min-w-0 max-w-[86%] space-y-2.5">
        <div className="rounded-[22px] rounded-tl-md border border-white/95 bg-white/86 px-4 py-3.5 shadow-[0_12px_28px_-16px_rgba(48,36,99,0.2)]">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <GroundingBadge mode={message.groundingMode} count={properties.length} />
          </div>
          {message.content ? (
            <SimpleMarkdown content={message.content} />
          ) : (
            <div className="flex items-center gap-1.5 py-1 text-xs text-[#6f698f]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#7c6ae6]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#a78bfa] [animation-delay:120ms]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#38bdf8] [animation-delay:240ms]" />
            </div>
          )}

          {message.webCitations.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#eeeafd] pt-2">
              {message.webCitations.slice(0, 4).map((cite) => (
                <a
                  key={cite.url}
                  href={cite.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-[210px] items-center gap-1 truncate rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10.5px] font-medium text-sky-700 hover:bg-sky-100"
                >
                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                  <span className="truncate">{cite.title}</span>
                </a>
              ))}
            </div>
          )}
        </div>

        {properties.length > 0 && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {properties.map((prop) => (
              <InlinePropertyCard
                key={prop.id}
                property={prop}
                isSelected={selectedPropertyId === prop.id}
                isSaved={savedIds.has(prop.id)}
                isCompared={comparedIds.has(prop.id)}
                onSelect={onSelectProperty}
                onToggleSave={onToggleSave}
                onToggleCompare={onToggleCompare}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
