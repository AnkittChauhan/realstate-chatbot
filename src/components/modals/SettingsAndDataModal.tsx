"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Database,
  Download,
  Loader2,
  Sparkles,
  Upload,
  User,
  X,
  AlertCircle,
} from "lucide-react";
import { SAMPLE_CSV_TEMPLATE } from "@/lib/ingestion/types";
import {
  BuyerProfile,
  DatasetStats,
  IngestionRun,
  PropertyType,
  formatInrPrice,
} from "@/lib/schema/property";
import { cn } from "@/lib/utils";

interface LocalFileInfo {
  file: string;
  exists: boolean;
  status: string;
  note?: string;
}

interface HealthInfo {
  geminiConfigured: boolean;
  chatModel: string;
  embeddingModel: string;
  embeddingDim: number;
  authorizedFetchEnabled: boolean;
}

interface SettingsAndDataModalProps {
  open: boolean;
  initialTab: "profile" | "data" | "ai";
  profile: BuyerProfile;
  stats: DatasetStats | null;
  onClose: () => void;
  onProfileSaved: (profile: BuyerProfile) => void;
  onDataUpdated: (stats: DatasetStats) => void;
}

export function SettingsAndDataModal({
  open,
  initialTab,
  profile,
  stats,
  onClose,
  onProfileSaved,
  onDataUpdated,
}: SettingsAndDataModalProps) {
  const [tab, setTab] = useState<"profile" | "data" | "ai">(initialTab);
  const [draft, setDraft] = useState<BuyerProfile>(profile);
  const [localitiesInput, setLocalitiesInput] = useState(profile.preferredLocalities.join(", "));
  const [budgetCrInput, setBudgetCrInput] = useState(
    profile.maxBudgetInr ? String(Number((profile.maxBudgetInr / 10000000).toFixed(2))) : ""
  );
  const [savingProfile, setSavingProfile] = useState(false);

  const [runs, setRuns] = useState<IngestionRun[]>([]);
  const [localFiles, setLocalFiles] = useState<LocalFileInfo[]>([]);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [embeddingBusy, setEmbeddingBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [fetchUrl, setFetchUrl] = useState("");

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    setDraft(profile);
    setLocalitiesInput(profile.preferredLocalities.join(", "));
    setBudgetCrInput(
      profile.maxBudgetInr
        ? profile.goal === "rent"
          ? String(profile.maxBudgetInr)
          : String(Number((profile.maxBudgetInr / 10000000).toFixed(2)))
        : ""
    );
  }, [profile]);

  const refreshDataInfo = async () => {
    const [ingRes, hRes] = await Promise.all([fetch("/api/ingest"), fetch("/api/health")]);
    if (ingRes.ok) {
      const data = await ingRes.json();
      setRuns(data.runs ?? []);
      setLocalFiles(data.localFiles ?? []);
      if (data.stats) onDataUpdated(data.stats);
    }
    if (hRes.ok) {
      setHealth(await hRes.json());
    }
  };

  useEffect(() => {
    if (!open) return;
    setStatusMsg(null);
    void refreshDataInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setStatusMsg(null);
    try {
      const parsedNum = Number.parseFloat(budgetCrInput);
      const maxBudgetInr = Number.isFinite(parsedNum) && parsedNum > 0
        ? draft.goal === "rent"
          ? Math.round(parsedNum)
          : Math.round(parsedNum * 10000000)
        : null;
      const payload: BuyerProfile = {
        ...draft,
        maxBudgetInr,
        preferredLocalities: localitiesInput
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Failed to save buyer profile.");
      const data = await res.json();
      onProfileSaved(data.profile);
      setStatusMsg({ kind: "ok", text: "Buyer profile saved — future answers will personalize around it." });
    } catch (err) {
      setStatusMsg({ kind: "err", text: err instanceof Error ? err.message : "Save failed." });
    } finally {
      setSavingProfile(false);
    }
  };

  const runIngestMode = async (mode: "99acres_local" | "seed") => {
    setIngesting(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ingestion failed.");
      setStatusMsg({
        kind: "ok",
        text: `Loaded +${data.run.insertedCount} new / ~${data.run.updatedCount} updated (skipped ${data.run.skippedCount}).${
          data.societiesLoaded ? ` Societies synced: ${data.societiesLoaded}.` : ""
        }`,
      });
      await refreshDataInfo();
    } catch (err) {
      setStatusMsg({ kind: "err", text: err instanceof Error ? err.message : "Ingestion error." });
    } finally {
      setIngesting(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIngesting(true);
    setStatusMsg(null);
    try {
      const content = await file.text();
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "file", fileName: file.name, content }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "File import failed.");
      setStatusMsg({
        kind: "ok",
        text: `Imported ${file.name}: +${data.run.insertedCount} new, ~${data.run.updatedCount} updated, ${data.run.skippedCount} skipped.`,
      });
      await refreshDataInfo();
    } catch (err) {
      setStatusMsg({ kind: "err", text: err instanceof Error ? err.message : "Import error." });
    } finally {
      setIngesting(false);
      e.target.value = "";
    }
  };

  const handleUrlFetch = async () => {
    if (!fetchUrl.trim()) return;
    setIngesting(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "url", url: fetchUrl.trim() }),
      });
      const data = await res.json();
      setStatusMsg({
        kind: res.ok && data.run.insertedCount > 0 ? "ok" : "err",
        text: data.errors?.[0] || `Loaded ${data.run.insertedCount} listing(s) from URL.`,
      });
      await refreshDataInfo();
    } catch (err) {
      setStatusMsg({ kind: "err", text: err instanceof Error ? err.message : "Fetch error." });
    } finally {
      setIngesting(false);
    }
  };

  const handleEmbed = async () => {
    setEmbeddingBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/embed", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Embedding failed.");
      setStatusMsg({
        kind: "ok",
        text: `Embedded ${data.indexed} new listings (skipped ${data.skipped}, failed ${data.failed}) via ${data.model}.`,
      });
      await refreshDataInfo();
    } catch (err) {
      setStatusMsg({ kind: "err", text: err instanceof Error ? err.message : "Embedding error." });
    } finally {
      setEmbeddingBusy(false);
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "aura-gurgaon-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleBhk = (bhk: number) => {
    setDraft((prev) => ({
      ...prev,
      preferredBhk: prev.preferredBhk.includes(bhk)
        ? prev.preferredBhk.filter((x) => x !== bhk)
        : [...prev.preferredBhk, bhk].sort(),
    }));
  };

  const togglePropType = (pt: PropertyType) => {
    setDraft((prev) => ({
      ...prev,
      propertyTypes: prev.propertyTypes.includes(pt)
        ? prev.propertyTypes.filter((x) => x !== pt)
        : [...prev.propertyTypes, pt],
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1b1734]/28 p-4 backdrop-blur-md">
      <div className="glass-card flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[28px]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/80 px-6 py-4">
          <div className="flex items-center gap-2">
            {(
              [
                { id: "profile", label: "Buyer Profile", icon: User },
                { id: "data", label: "Data & Import", icon: Database },
                { id: "ai", label: "AI Status", icon: Sparkles },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  setStatusMsg(null);
                }}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all",
                  tab === id
                    ? "bg-[#1b1734] text-white shadow-sm"
                    : "text-[#5e5a78] hover:bg-white/75"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-full p-1.5 text-[#5e5a78] hover:bg-white/80 hover:text-[#1b1734]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Status Toast */}
        {statusMsg && (
          <div
            className={cn(
              "mx-6 mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium",
              statusMsg.kind === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-700"
            )}
          >
            {statusMsg.kind === "ok" ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Body */}
        <div className="aura-scroll flex-1 overflow-y-auto px-6 py-5">
          {tab === "profile" && (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[#4a4468]">
                  Display Name
                  <input
                    type="text"
                    value={draft.displayName}
                    onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[#e3ddfa] bg-white/85 px-3 py-2 text-sm text-[#1b1734] outline-none focus:border-[#7c6ae6]"
                  />
                </label>
                <label className="block text-xs font-medium text-[#4a4468]">
                  Goal
                  <select
                    value={draft.goal}
                    onChange={(e) =>
                      setDraft({ ...draft, goal: e.target.value as BuyerProfile["goal"] })
                    }
                    className="mt-1 w-full rounded-xl border border-[#e3ddfa] bg-white/85 px-3 py-2 text-sm text-[#1b1734] outline-none focus:border-[#7c6ae6]"
                  >
                    <option value="buy">Buy (End-use)</option>
                    <option value="invest">Invest (Appreciation / Yield)</option>
                    <option value="rent">Rent</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[#4a4468]">
                  Max Budget ({draft.goal === "rent" ? "INR / month" : "Crores ₹"})
                  <input
                    type="number"
                    step={draft.goal === "rent" ? "1000" : "0.1"}
                    value={budgetCrInput}
                    onChange={(e) => setBudgetCrInput(e.target.value)}
                    placeholder={draft.goal === "rent" ? "75000" : "3"}
                    className="mt-1 w-full rounded-xl border border-[#e3ddfa] bg-white/85 px-3 py-2 text-sm text-[#1b1734] outline-none focus:border-[#7c6ae6]"
                  />
                </label>
                <label className="block text-xs font-medium text-[#4a4468]">
                  Commute Hub
                  <input
                    type="text"
                    value={draft.commuteHub}
                    onChange={(e) => setDraft({ ...draft, commuteHub: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[#e3ddfa] bg-white/85 px-3 py-2 text-sm text-[#1b1734] outline-none focus:border-[#7c6ae6]"
                  />
                </label>
              </div>

              <label className="block text-xs font-medium text-[#4a4468]">
                Preferred Gurgaon Localities / Sectors (comma-separated)
                <input
                  type="text"
                  value={localitiesInput}
                  onChange={(e) => setLocalitiesInput(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#e3ddfa] bg-white/85 px-3 py-2 text-sm text-[#1b1734] outline-none focus:border-[#7c6ae6]"
                />
              </label>

              <div>
                <p className="text-xs font-medium text-[#4a4468]">Preferred BHK</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4, 5].map((bhk) => (
                    <button
                      key={bhk}
                      type="button"
                      onClick={() => toggleBhk(bhk)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                        draft.preferredBhk.includes(bhk)
                          ? "border-[#7c6ae6] bg-[#7c6ae6] text-white"
                          : "border-[#dfd9f7] bg-white/80 text-[#4f4875]"
                      )}
                    >
                      {bhk} BHK
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-[#4a4468]">Property Types</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(["apartment", "villa", "builder_floor", "plot", "penthouse"] as PropertyType[]).map(
                    (pt) => (
                      <button
                        key={pt}
                        type="button"
                        onClick={() => togglePropType(pt)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-semibold capitalize transition-colors",
                          draft.propertyTypes.includes(pt)
                            ? "border-[#1b1734] bg-[#1b1734] text-white"
                            : "border-[#dfd9f7] bg-white/80 text-[#4f4875]"
                        )}
                      >
                        {pt.replace("_", " ")}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[#4a4468]">
                  Possession Preference
                  <select
                    value={draft.possessionPref}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        possessionPref: e.target.value as BuyerProfile["possessionPref"],
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-[#e3ddfa] bg-white/85 px-3 py-2 text-sm text-[#1b1734] outline-none focus:border-[#7c6ae6]"
                  >
                    <option value="ready_to_move">Ready to Move</option>
                    <option value="under_construction">Under Construction</option>
                    <option value="unknown">No Preference</option>
                  </select>
                </label>
                <label className="block text-xs font-medium text-[#4a4468]">
                  Notes for Aura AI
                  <input
                    type="text"
                    value={draft.notes}
                    onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                    placeholder="e.g. Prefer gated societies with metro walk"
                    className="mt-1 w-full rounded-xl border border-[#e3ddfa] bg-white/85 px-3 py-2 text-sm text-[#1b1734] outline-none focus:border-[#7c6ae6]"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-2">
                <p className="text-[11px] text-[#756f94]">
                  Current cap: {formatInrPrice(draft.maxBudgetInr, draft.goal === "rent" ? "rent" : "sale")}
                </p>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="lavender-pill-btn inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold text-[#1b1734]"
                >
                  {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Preferences
                </button>
              </div>
            </form>
          )}

          {tab === "data" && (
            <div className="space-y-4">
              {/* Dataset summary metrics */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: "Total Listings", value: stats?.totalProperties ?? 0 },
                  { label: "Apartments", value: stats?.apartmentCount ?? 0 },
                  { label: "Houses / Villas", value: stats?.villaCount ?? 0 },
                  { label: "Plots / Societies", value: `${stats?.plotCount ?? 0} / ${stats?.societyCount ?? 0}` },
                ].map((m) => (
                  <div key={m.label} className="rounded-2xl border border-white/90 bg-white/75 p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-[#807a9c]">{m.label}</p>
                    <p className="mt-1 text-base font-bold text-[#1b1734]">{m.value}</p>
                  </div>
                ))}
              </div>

              {/* Local 99Acres 2023 Dataset Loader */}
              <div className="rounded-2xl border border-[#e3ddfa] bg-white/80 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[#1b1734]">
                      Local 99Acres Gurgaon Dataset (2023 Snapshot)
                    </h3>
                    <p className="text-[11px] text-[#6d678c]">
                      Sale-only CSVs kept gitignored locally per <code>LICENSE.txt</code>.
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={ingesting}
                      onClick={() => void runIngestMode("99acres_local")}
                      className="lavender-pill-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] font-semibold text-[#1b1734]"
                    >
                      {ingesting && <Loader2 className="h-3 w-3 animate-spin" />}
                      Import 99Acres CSVs
                    </button>
                    <button
                      type="button"
                      disabled={ingesting}
                      onClick={() => void runIngestMode("seed")}
                      className="rounded-full border border-[#ddd7f6] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#4e4873] hover:bg-[#f6f4ff]"
                    >
                      + Sample Rent/Seed
                    </button>
                  </div>
                </div>

                {localFiles.length > 0 && (
                  <div className="mt-3 space-y-1">
                    {localFiles.map((f) => (
                      <div
                        key={f.file}
                        className="flex items-center justify-between rounded-lg bg-[#f8f6ff] px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="font-mono font-medium text-[#2c254e]">{f.file}</span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            !f.exists
                              ? "bg-slate-200 text-slate-600"
                              : f.status === "skipped_duplicate"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-100 text-emerald-700"
                          )}
                        >
                          {!f.exists
                            ? "Missing"
                            : f.status === "skipped_duplicate"
                              ? "Skipped (Dup)"
                              : f.status === "enrichment_table"
                                ? "Societies"
                                : "Ready"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Custom CSV / JSON Upload */}
              <div className="rounded-2xl border border-dashed border-[#c7b9fa] bg-white/65 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[#1b1734]">Upload Custom CSV / JSON / JSONL</h3>
                    <p className="text-[11px] text-[#6d678c]">
                      Supports MagicBricks-style or 99Acres-style columns with automatic deduplication.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={downloadTemplate}
                      className="inline-flex items-center gap-1 rounded-full border border-[#dfd9f7] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#4f4875] hover:bg-[#f6f4ff]"
                    >
                      <Download className="h-3 w-3" />
                      Template
                    </button>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#1b1734] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#2c2552]">
                      <Upload className="h-3 w-3" />
                      Upload File
                      <input
                        type="file"
                        accept=".csv,.json,.jsonl,.ndjson"
                        className="hidden"
                        onChange={(e) => void handleFileUpload(e)}
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Optional Authorized URL Collector (env gated) */}
              <div className="rounded-2xl border border-white/90 bg-white/75 p-4">
                <h3 className="text-xs font-bold text-[#1b1734]">
                  Authorized Single-URL Fetch{" "}
                  <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                    {health?.authorizedFetchEnabled ? "Enabled" : "Disabled in .env.local"}
                  </span>
                </h3>
                <p className="mt-0.5 text-[11px] text-[#6d678c]">
                  Respects <code>robots.txt</code>, rate-limits requests, and stops cleanly on 403/429/CAPTCHAs.
                </p>
                <div className="mt-2 flex gap-2">
                  <input
                    type="url"
                    value={fetchUrl}
                    onChange={(e) => setFetchUrl(e.target.value)}
                    placeholder="https://example.com/listing-page"
                    className="min-w-0 flex-1 rounded-xl border border-[#e3ddfa] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#7c6ae6]"
                  />
                  <button
                    type="button"
                    disabled={ingesting || !fetchUrl.trim()}
                    onClick={() => void handleUrlFetch()}
                    className="rounded-xl border border-[#dfd9f7] bg-white px-3 py-1.5 text-xs font-semibold text-[#1b1734] hover:bg-[#f6f4ff] disabled:opacity-50"
                  >
                    Read URL
                  </button>
                </div>
              </div>

              {/* Recent Ingestion Runs */}
              {runs.length > 0 && (
                <div>
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#807a9c]">
                    Ingestion History
                  </p>
                  <div className="mt-1.5 space-y-1.5">
                    {runs.slice(0, 6).map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/75 px-3 py-2 text-[11px]"
                      >
                        <div>
                          <span className="font-semibold text-[#1b1734]">{r.source}</span>{" "}
                          <span className="text-[#6d678c]">
                            (+{r.insertedCount} / ~{r.updatedCount} / skip {r.skippedCount})
                          </span>
                          {r.errorSummary && (
                            <p className="text-[10px] text-[#7c7698]">{r.errorSummary}</p>
                          )}
                        </div>
                        <span className="rounded-full bg-[#f0ecff] px-2 py-0.5 text-[10px] font-semibold capitalize text-[#5c46c9]">
                          {r.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "ai" && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-white/90 bg-white/80 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#1b1734]">Gemini API Connection</h3>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                      health?.geminiConfigured
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-amber-100 text-amber-800"
                    )}
                  >
                    {health?.geminiConfigured ? "Configured in .env.local" : "Not Configured"}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#5c5678]">
                  For security, <code>GEMINI_API_KEY</code> is kept strictly server-side inside{" "}
                  <code>.env.local</code> and is never sent to the browser. Without a key, Aura AI runs in
                  deterministic <strong>Dataset Search Mode</strong> (SQL filters + FTS5 + society info + EMI math).
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-[#f7f4ff] p-2.5">
                    <span className="block text-[10px] uppercase text-[#807a9c]">Chat Model</span>
                    <span className="font-mono font-semibold text-[#1b1734]">
                      {health?.chatModel ?? "gemini-helium"}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#f7f4ff] p-2.5">
                    <span className="block text-[10px] uppercase text-[#807a9c]">Embeddings</span>
                    <span className="font-mono font-semibold text-[#1b1734]">
                      {health?.embeddingModel ?? "gemini-embedding-001"} ({health?.embeddingDim ?? 768}d)
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-white/90 bg-white/80 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#1b1734]">Vector Embedding Index</h4>
                    <p className="text-[11px] text-[#6d678c]">
                      {stats?.embeddedCount ?? 0} of {stats?.totalProperties ?? 0} listings indexed (SQL + FTS5
                      works on 100% of rows even before embedding).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={embeddingBusy || !health?.geminiConfigured}
                    onClick={() => void handleEmbed()}
                    className="lavender-pill-btn inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[11px] font-semibold text-[#1b1734] disabled:opacity-50"
                  >
                    {embeddingBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                    Index Next Batch
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
