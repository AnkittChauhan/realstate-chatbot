"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Menu, PanelRightOpen, Sparkles, X } from "lucide-react";
import { AttachedImage, ComposerBar } from "@/components/chat/ComposerBar";
import { IridescentOrb } from "@/components/chat/IridescentOrb";
import { MessageBubble } from "@/components/chat/MessageBubble";
import { SettingsAndDataModal } from "@/components/modals/SettingsAndDataModal";
import { PreviewPanel, PreviewTab } from "@/components/preview/PreviewPanel";
import { Sidebar } from "@/components/sidebar/Sidebar";
import {
  BuyerProfile,
  BuyerProfileSchema,
  ChatMessage,
  ConversationSummary,
  DatasetStats,
  GroundingMode,
  PropertyRecord,
  WebCitation,
} from "@/lib/schema/property";

const STARTER_PROMPTS = [
  "3 BHK ready apartments under ₹3 Cr",
  "Independent villas in Sector 65 or DLF",
  "Residential plots in Gurgaon under ₹4 Cr",
  "Tell me about Smartworld One DXP facilities",
  "Calculate EMI for a ₹2.5 Cr property",
];

export function AppShell() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [profile, setProfile] = useState<BuyerProfile>(() => BuyerProfileSchema.parse({}));
  const [stats, setStats] = useState<DatasetStats | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(true);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [compareItems, setCompareItems] = useState<PropertyRecord[]>([]);
  const [selectedProperty, setSelectedProperty] = useState<PropertyRecord | null>(null);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("3d");

  const [inputValue, setInputValue] = useState("");
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [toolStatus, setToolStatus] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"profile" | "data" | "ai">("profile");
  const [helpOpen, setHelpOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, toolStatus]);

  const loadBootstrap = useCallback(async () => {
    const [convRes, profRes, healthRes, savedRes, propRes] = await Promise.all([
      fetch("/api/conversations"),
      fetch("/api/profile"),
      fetch("/api/health"),
      fetch("/api/saved"),
      fetch("/api/properties?limit=1"),
    ]);

    if (convRes.ok) {
      const cData = await convRes.json();
      setConversations(cData.conversations ?? []);
    }
    if (profRes.ok) {
      const pData = await profRes.json();
      if (pData.profile) setProfile(pData.profile);
    }
    if (healthRes.ok) {
      const hData = await healthRes.json();
      setGeminiConfigured(Boolean(hData.geminiConfigured));
      if (hData.stats) setStats(hData.stats);
    }
    if (savedRes.ok) {
      const sData = await savedRes.json();
      setSavedIds(new Set(sData.savedIds ?? []));
    }
    if (propRes.ok) {
      const prData = await propRes.json();
      if (prData.properties?.[0]) {
        setSelectedProperty((prev) => prev ?? prData.properties[0]);
      }
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const handleSelectConversation = async (id: string) => {
    setActiveConversationId(id);
    setMobileNavOpen(false);
    const res = await fetch(`/api/conversations/${id}`);
    if (!res.ok) return;
    const data = await res.json();
    setMessages(data.messages ?? []);
    const lastWithProps = [...(data.messages ?? [])]
      .reverse()
      .find((m: ChatMessage) => m.citedProperties && m.citedProperties.length > 0);
    if (lastWithProps?.citedProperties?.[0]) {
      setSelectedProperty(lastWithProps.citedProperties[0]);
    }
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    setActiveConversationId(null);
    setMessages([]);
    setToolStatus(null);
    setIsStreaming(false);
    setMobileNavOpen(false);
  };

  const handleDeleteConversation = async (id: string) => {
    await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      handleNewChat();
    }
  };

  const handleToggleSave = async (propertyId: string) => {
    const isCurrentlySaved = savedIds.has(propertyId);
    if (isCurrentlySaved) {
      setSavedIds((prev) => {
        const next = new Set(prev);
        next.delete(propertyId);
        return next;
      });
      await fetch(`/api/saved?propertyId=${encodeURIComponent(propertyId)}`, { method: "DELETE" });
    } else {
      setSavedIds((prev) => new Set(prev).add(propertyId));
      await fetch("/api/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId }),
      });
    }
  };

  const handleToggleCompare = (property: PropertyRecord) => {
    setCompareItems((prev) => {
      if (prev.some((p) => p.id === property.id)) {
        return prev.filter((p) => p.id !== property.id);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), property];
      }
      return [...prev, property];
    });
    setPreviewTab("compare");
  };

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? inputValue).trim();
    if (!text || isStreaming) return;

    const localImage = attachedImage;
    setInputValue("");
    setAttachedImage(null);
    setIsStreaming(true);
    setToolStatus("Thinking…");

    const tempUserId = `u_${Date.now()}`;
    const tempAssistantId = `a_${Date.now()}`;

    const userMsg: ChatMessage = {
      id: tempUserId,
      conversationId: activeConversationId ?? "pending",
      role: "user",
      content: text,
      groundingMode: "dataset",
      citedPropertyIds: [],
      webCitations: [],
      toolTrace: [],
      imagePreview: localImage?.previewUrl ?? null,
      createdAt: new Date().toISOString(),
    };

    const assistantMsg: ChatMessage = {
      id: tempAssistantId,
      conversationId: activeConversationId ?? "pending",
      role: "assistant",
      content: "",
      groundingMode: geminiConfigured ? "dataset" : "fallback",
      citedPropertyIds: [],
      citedProperties: [],
      webCitations: [],
      toolTrace: [],
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: activeConversationId ?? undefined,
          message: text,
          webSearchEnabled,
          image: localImage
            ? { base64: localImage.base64, mimeType: localImage.mimeType }
            : null,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`Chat server returned HTTP ${response.status}.`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const line = frame.trim();
          if (!line.startsWith("data:")) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr) continue;
          const event = JSON.parse(payloadStr) as {
            type: string;
            conversationId?: string;
            label?: string;
            text?: string;
            properties?: PropertyRecord[];
            groundingMode?: GroundingMode;
            webCitations?: WebCitation[];
            message?: string;
          };

          if (event.type === "meta" && event.conversationId) {
            setActiveConversationId(event.conversationId);
          } else if (event.type === "tool_status" && event.label) {
            setToolStatus(event.label);
          } else if (event.type === "properties" && event.properties) {
            const props = event.properties;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId ? { ...m, citedProperties: props } : m
              )
            );
            if (props[0]) {
              setSelectedProperty(props[0]);
            }
          } else if (event.type === "text_delta" && event.text) {
            setToolStatus(null);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId ? { ...m, content: m.content + event.text } : m
              )
            );
          } else if (event.type === "citations") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      groundingMode: event.groundingMode ?? m.groundingMode,
                      webCitations: event.webCitations ?? m.webCitations,
                    }
                  : m
              )
            );
          } else if (event.type === "error") {
            setToolStatus(null);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      content: m.content || `Error: ${event.message ?? "Unable to respond."}`,
                    }
                  : m
              )
            );
          }
        }
      }

      // Refresh sidebar chats list after completion
      const convRes = await fetch("/api/conversations");
      if (convRes.ok) {
        const cData = await convRes.json();
        setConversations(cData.conversations ?? []);
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId
              ? {
                  ...m,
                  content:
                    m.content ||
                    `Could not reach chat service: ${err instanceof Error ? err.message : "Unknown error"}`,
                }
              : m
          )
        );
      }
    } finally {
      setIsStreaming(false);
      setToolStatus(null);
      abortRef.current = null;
    }
  };

  const comparedIds = new Set(compareItems.map((p) => p.id));

  return (
    <div className="relative flex h-screen w-screen overflow-hidden p-3 lg:p-4">
      <div className="relative mx-auto flex h-full w-full max-w-[1600px] gap-3 lg:gap-4">
        {/* Desktop Left Sidebar */}
        <div className="hidden h-full w-[256px] shrink-0 lg:block">
          <Sidebar
            conversations={conversations}
            activeConversationId={activeConversationId}
            profile={profile}
            stats={stats}
            onNewChat={handleNewChat}
            onSelectConversation={handleSelectConversation}
            onDeleteConversation={handleDeleteConversation}
            onOpenSettings={(t) => {
              setModalTab(t);
              setModalOpen(true);
            }}
            onOpenHelp={() => setHelpOpen(true)}
          />
        </div>

        {/* Mobile Left Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-40 flex bg-[#1b1734]/20 backdrop-blur-sm lg:hidden">
            <div className="h-full w-[280px] p-3">
              <Sidebar
                conversations={conversations}
                activeConversationId={activeConversationId}
                profile={profile}
                stats={stats}
                onNewChat={handleNewChat}
                onSelectConversation={handleSelectConversation}
                onDeleteConversation={handleDeleteConversation}
                onOpenSettings={(t) => {
                  setMobileNavOpen(false);
                  setModalTab(t);
                  setModalOpen(true);
                }}
                onOpenHelp={() => {
                  setMobileNavOpen(false);
                  setHelpOpen(true);
                }}
                onCloseMobile={() => setMobileNavOpen(false)}
              />
            </div>
            <div className="flex-1" onClick={() => setMobileNavOpen(false)} />
          </div>
        )}

        {/* Center Chat Workspace */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden px-1 py-2 md:px-4">
          {/* Mobile top controls */}
          <div className="mb-2 flex items-center justify-between lg:hidden">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="glass-card rounded-full p-2 text-[#1b1734]"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-sm font-bold text-[#1b1734]">Aura AI</span>
            <button
              type="button"
              onClick={() => setMobilePreviewOpen(true)}
              className="glass-card rounded-full p-2 text-[#1b1734] xl:hidden"
              aria-label="Open 3D preview"
            >
              <PanelRightOpen className="h-4 w-4" />
            </button>
          </div>

          {/* Hero Header + Iridescent Orb matching mockup */}
          <header className="flex shrink-0 items-center justify-between gap-4 px-2 pb-3 pt-1">
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-[#5f597d] sm:text-[13px]">
                Just Type Your Question And Get
                <br className="hidden sm:inline" /> Expert AI-Driven Answers In Seconds!
              </p>
              <h2 className="mt-2 text-[26px] font-extrabold leading-[1.08] tracking-tight text-[#1b1734] sm:text-[34px] xl:text-[38px]">
                What Can I Do For
                <br />
                You Today?
              </h2>
              {!geminiConfigured && (
                <button
                  type="button"
                  onClick={() => {
                    setModalTab("ai");
                    setModalOpen(true);
                  }}
                  className="mt-2 inline-flex whitespace-nowrap items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/90 px-2.5 py-0.5 text-[10.5px] font-semibold text-amber-800 hover:bg-amber-100"
                >
                  <Sparkles className="h-3 w-3 shrink-0" />
                  Dataset Search Mode · Add GEMINI_API_KEY in .env.local
                </button>
              )}
            </div>
            <IridescentOrb className="hidden sm:block" />
          </header>

          {/* Messages Stream */}
          <div className="aura-scroll flex-1 space-y-4 overflow-y-auto px-2 pb-4">
            {messages.length === 0 ? (
              <div className="mt-4 space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7c7698]">
                  Try asking Aura AI
                </p>
                <div className="flex flex-wrap gap-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void handleSendMessage(prompt)}
                      className="glass-card rounded-full px-3.5 py-2 text-[12px] font-medium text-[#2c254e] transition-all hover:-translate-y-0.5 hover:border-[#c9bbf8]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
                {stats && stats.totalProperties === 0 && (
                  <div className="glass-card mt-4 rounded-2xl p-4 text-xs text-[#4f4875]">
                    No properties loaded yet. Open{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setModalTab("data");
                        setModalOpen(true);
                      }}
                      className="font-semibold text-[#5c46c9] underline"
                    >
                      Data &amp; Import
                    </button>{" "}
                    to ingest your local 99Acres 2023 CSVs in one click.
                  </div>
                )}
              </div>
            ) : (
              messages.map((msg) => (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  selectedPropertyId={selectedProperty?.id ?? null}
                  savedIds={savedIds}
                  comparedIds={comparedIds}
                  onSelectProperty={(p) => {
                    setSelectedProperty(p);
                    setPreviewTab("3d");
                  }}
                  onToggleSave={(id) => void handleToggleSave(id)}
                  onToggleCompare={handleToggleCompare}
                />
              ))
            )}

            {toolStatus && (
              <div className="flex items-center gap-2 pl-11 text-[11.5px] font-medium text-[#6857c2]">
                <span className="h-2 w-2 animate-ping rounded-full bg-[#7c6ae6]" />
                {toolStatus}
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>

          {/* Bottom Floating Composer */}
          <div className="shrink-0 px-1 pt-1">
            <ComposerBar
              value={inputValue}
              onChange={setInputValue}
              onSubmit={() => void handleSendMessage()}
              onStop={() => abortRef.current?.abort()}
              isStreaming={isStreaming}
              webSearchEnabled={webSearchEnabled}
              onToggleWebSearch={() => setWebSearchEnabled((v) => !v)}
              attachedImage={attachedImage}
              onAttachImage={setAttachedImage}
            />
          </div>
        </main>

        {/* Desktop Right Preview Panel */}
        <div className="hidden h-full w-[380px] shrink-0 xl:block 2xl:w-[420px]">
          <PreviewPanel
            property={selectedProperty}
            activeTab={previewTab}
            onTabChange={setPreviewTab}
            compareItems={compareItems}
            onRemoveCompare={(id) => setCompareItems((prev) => prev.filter((p) => p.id !== id))}
            onSelectProperty={setSelectedProperty}
          />
        </div>

        {/* Drawer Preview Panel for tablets/laptops < xl */}
        {mobilePreviewOpen && (
          <div className="fixed inset-0 z-40 flex justify-end bg-[#1b1734]/20 backdrop-blur-sm xl:hidden">
            <div className="flex-1" onClick={() => setMobilePreviewOpen(false)} />
            <div className="relative h-full w-full max-w-[420px] p-3">
              <button
                type="button"
                onClick={() => setMobilePreviewOpen(false)}
                className="absolute right-6 top-6 z-10 rounded-full bg-white/90 p-1.5 text-[#1b1734] shadow"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
              <PreviewPanel
                property={selectedProperty}
                activeTab={previewTab}
                onTabChange={setPreviewTab}
                compareItems={compareItems}
                onRemoveCompare={(id) => setCompareItems((prev) => prev.filter((p) => p.id !== id))}
                onSelectProperty={setSelectedProperty}
              />
            </div>
          </div>
        )}
      </div>

      {/* Settings / Buyer Profile / Data Manager Modal */}
      <SettingsAndDataModal
        open={modalOpen}
        initialTab={modalTab}
        profile={profile}
        stats={stats}
        onClose={() => setModalOpen(false)}
        onProfileSaved={(p) => setProfile(p)}
        onDataUpdated={(s) => setStats(s)}
      />

      {/* Lightweight Help & Grounding Guide Modal */}
      {helpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1b1734]/28 p-4 backdrop-blur-md">
          <div className="glass-card w-full max-w-md rounded-[26px] p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1b1734]">How Aura AI Answers</h3>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="rounded-full p-1 text-[#5e5a78] hover:bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#4f4875]">
              <li>
                <strong className="text-[#1b1734]">Dataset Match:</strong> Prices, BHK, area, ratings, and
                society distances come strictly from your local SQLite dataset (99Acres 2023 Gurgaon CSVs —
                sale-only historical snapshot).
              </li>
              <li>
                <strong className="text-[#1b1734]">General Advisory:</strong> Extra questions (stamp duty,
                home loans, negotiation tips) are answered by Gemini and labeled clearly.
              </li>
              <li>
                <strong className="text-[#1b1734]">Globe (Web) Toggle:</strong> Turn on live Google Search
                grounding in the composer for current market pricing beyond the 2023 snapshot.
              </li>
              <li>
                <strong className="text-[#1b1734]">3D Preview:</strong> Automatically adapts between tower,
                house, and residential plot massing models with real <code>.obj</code> export.
              </li>
            </ul>
            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              className="lavender-pill-btn mt-5 w-full rounded-full py-2 text-xs font-semibold text-[#1b1734]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
