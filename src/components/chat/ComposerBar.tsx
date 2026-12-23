"use client";

import React, { useRef, useState } from "react";
import { AudioLines, Globe, Image as ImageIcon, Mic, Square, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface AttachedImage {
  base64: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  previewUrl: string;
  name: string;
}

interface ComposerBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  isStreaming: boolean;
  webSearchEnabled: boolean;
  onToggleWebSearch: () => void;
  attachedImage: AttachedImage | null;
  onAttachImage: (img: AttachedImage | null) => void;
  disabled?: boolean;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function ComposerBar({
  value,
  onChange,
  onSubmit,
  onStop,
  isStreaming,
  webSearchEnabled,
  onToggleWebSearch,
  attachedImage,
  onAttachImage,
  disabled,
}: ComposerBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [isListening, setIsListening] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? "");
      const base64 = dataUrl.split(",")[1] ?? "";
      if (base64) {
        onAttachImage({
          base64,
          mimeType: file.type as AttachedImage["mimeType"],
          previewUrl: dataUrl,
          name: file.name,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const toggleVoice = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as Record<string, unknown>;
    const SpeechCtor = (win.SpeechRecognition ?? win.webkitSpeechRecognition) as
      | (new () => SpeechRecognitionLike)
      | undefined;

    if (!SpeechCtor) {
      return;
    }

    const rec = new SpeechCtor();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) {
        onChange(value ? `${value} ${transcript}` : transcript);
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  };

  return (
    <div className="glass-card relative rounded-[24px] px-4 pb-3 pt-3.5 transition-shadow focus-within:shadow-[0_14px_34px_-16px_rgba(92,74,196,0.32)]">
      {attachedImage && (
        <div className="mb-2.5 flex items-center gap-2 rounded-xl border border-[#e5dffd] bg-[#f7f4ff] p-1.5 pr-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={attachedImage.previewUrl}
            alt={attachedImage.name}
            className="h-10 w-10 rounded-lg object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-[#1b1734]">{attachedImage.name}</p>
            <p className="text-[10.5px] text-[#736d91]">Attached for visual matching</p>
          </div>
          <button
            type="button"
            onClick={() => onAttachImage(null)}
            className="rounded-full p-1 text-[#6b6687] hover:bg-white hover:text-[#1b1734]"
            aria-label="Remove attached image"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <textarea
        rows={1}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (!isStreaming && value.trim()) onSubmit();
          }
        }}
        placeholder="What are you looking for?"
        className="max-h-28 w-full resize-none overflow-hidden bg-transparent text-[14px] leading-5 text-[#1b1734] placeholder-[#827da0] outline-none"
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onChange("");
              onAttachImage(null);
            }}
            title="Clear prompt"
            aria-label="Clear prompt"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#5e5a78] transition-colors hover:bg-[#f1edff] hover:text-[#1b1734]"
          >
            <X className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Attach floorplan or interior image"
            aria-label="Attach image"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#5e5a78] transition-colors hover:bg-[#f1edff] hover:text-[#1b1734]"
          >
            <ImageIcon className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleWebSearch}
            title={
              webSearchEnabled
                ? "Live Google Search grounding enabled"
                : "Enable live Google Search grounding"
            }
            aria-pressed={webSearchEnabled}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-full px-2 transition-all",
              webSearchEnabled
                ? "bg-[#e9e2ff] text-[#5c46c9] ring-1 ring-[#b8a7f5]"
                : "text-[#5e5a78] hover:bg-[#f1edff] hover:text-[#1b1734]"
            )}
          >
            <Globe className="h-4 w-4" />
            {webSearchEnabled && <span className="text-[11px] font-semibold">Web</span>}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleVoice}
            title={isListening ? "Stop voice input" : "Voice input (browser speech)"}
            aria-label="Voice input"
            className={cn(
              "flex h-9 w-9 items-center justify-center rounded-full transition-colors",
              isListening
                ? "bg-rose-100 text-rose-600 ring-2 ring-rose-300"
                : "text-[#5e5a78] hover:bg-[#f1edff] hover:text-[#1b1734]"
            )}
          >
            <Mic className="h-4 w-4" />
          </button>

          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              title="Stop generating"
              aria-label="Stop generating"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1b1734] text-white shadow-[0_8px_18px_-8px_rgba(27,23,52,0.8)] transition-transform hover:scale-105"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              disabled={!value.trim() || disabled}
              onClick={onSubmit}
              title="Send message"
              aria-label="Send message"
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-full bg-[#1b1734] text-white shadow-[0_8px_18px_-8px_rgba(27,23,52,0.75)] transition-all",
                !value.trim() || disabled
                  ? "cursor-not-allowed opacity-45"
                  : "hover:scale-105 hover:bg-[#2a244f]"
              )}
            >
              <AudioLines className="h-4.5 w-4.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
