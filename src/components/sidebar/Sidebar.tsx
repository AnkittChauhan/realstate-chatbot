"use client";

import React from "react";
import {
  Database,
  HelpCircle,
  MessageSquare,
  Plus,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { BrandIcon } from "@/components/ui/BrandIcon";
import { BuyerProfile, ConversationSummary, DatasetStats } from "@/lib/schema/property";
import { cn } from "@/lib/utils";

interface SidebarProps {
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  profile: BuyerProfile;
  stats: DatasetStats | null;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onOpenSettings: (tab: "profile" | "data" | "ai") => void;
  onOpenHelp: () => void;
  onCloseMobile?: () => void;
}

export function Sidebar({
  conversations,
  activeConversationId,
  profile,
  stats,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onOpenSettings,
  onOpenHelp,
  onCloseMobile,
}: SidebarProps) {
  const initials = profile.displayName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <aside className="glass-panel flex h-full w-full flex-col rounded-[26px] px-4 py-5">
      {/* Brand header */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2.5">
          <BrandIcon />
          <div className="min-w-0">
            <h1 className="text-[17px] font-bold tracking-tight text-[#1b1734]">Aura AI</h1>
          </div>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-full p-1.5 text-[#5e5a78] hover:bg-white/70 lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Primary CTA */}
      <button
        type="button"
        onClick={onNewChat}
        className="lavender-pill-btn mt-5 flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-[13px] font-semibold text-[#1b1734] transition-transform active:scale-[0.98]"
      >
        <Plus className="h-4 w-4" />
        New Chat
      </button>

      {/* Recent Chats */}
      <div className="mt-6 flex min-h-0 flex-1 flex-col">
        <p className="px-2 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-[#807a9c]">
          Recent Chats
        </p>

        <div className="aura-scroll mt-2 flex-1 space-y-1 overflow-y-auto pr-0.5">
          {conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs text-[#807a9c]">No conversations yet.</p>
          ) : (
            conversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              return (
                <div
                  key={conv.id}
                  className={cn(
                    "group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 transition-all",
                    isActive
                      ? "bg-[#ebe7fa]/90 text-[#1b1734] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]"
                      : "text-[#4e4969] hover:bg-white/55 hover:text-[#1b1734]"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <MessageSquare
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        isActive ? "text-[#5a46c8]" : "text-[#7c7698]"
                      )}
                    />
                    <span className="truncate text-[12.5px] font-medium">{conv.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(conv.id)}
                    aria-label={`Delete ${conv.title}`}
                    className="rounded-md p-1 text-[#8f89aa] opacity-0 transition-opacity hover:bg-white/80 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Dataset Status Pill */}
      <button
        type="button"
        onClick={() => onOpenSettings("data")}
        className="mt-3 flex w-full items-center gap-2.5 rounded-2xl border border-white/85 bg-white/62 px-3 py-2.5 text-left transition-colors hover:bg-white/85"
      >
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#efeaff] text-[#6650d6]">
          <Database className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11.5px] font-semibold text-[#1b1734]">
            {stats ? `${stats.totalProperties} Gurgaon Listings` : "Loading dataset…"}
          </p>
          <p className="truncate text-[10px] text-[#726c90]">
            {stats && stats.societyCount > 0
              ? `${(stats.apartmentCount / 1000).toFixed(1)}k flats · ${(stats.villaCount / 1000).toFixed(1)}k villas · ${(stats.plotCount / 1000).toFixed(1)}k plots`
              : "Import 99Acres / CSV / JSON"}
          </p>
        </div>
      </button>

      {/* Bottom Profile + Help */}
      <div className="mt-4 space-y-2 border-t border-white/75 pt-4">
        <div className="flex items-center justify-between gap-2 px-1">
          <button
            type="button"
            onClick={() => onOpenSettings("profile")}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white bg-gradient-to-br from-[#2d2654] to-[#6351b8] text-[11px] font-bold text-white shadow-sm">
              {initials || "AR"}
            </div>
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-semibold text-[#1b1734]">
                {profile.displayName}
              </p>
              <p className="truncate text-[10px] capitalize text-[#7a7496]">
                {profile.goal} · Personal profile
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onOpenSettings("ai")}
            aria-label="Open settings"
            title="Settings & AI Status"
            className="rounded-full p-1.5 text-[#5e5a78] transition-colors hover:bg-white/75 hover:text-[#1b1734]"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenHelp}
          className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-[12px] font-medium text-[#5e5a78] transition-colors hover:bg-white/60 hover:text-[#1b1734]"
        >
          <HelpCircle className="h-4 w-4 text-[#7c7698]" />
          Help & Support
        </button>
      </div>
    </aside>
  );
}
