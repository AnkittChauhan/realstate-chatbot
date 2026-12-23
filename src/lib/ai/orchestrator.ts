import { GoogleGenAI } from "@google/genai";
import { AuraDatabase } from "@/lib/db/sqlite";
import { runFallbackAssistant } from "@/lib/ai/fallback";
import { executeToolCall, getGeminiToolDeclarations } from "@/lib/ai/tools";
import {
  BuyerProfile,
  DatasetStats,
  GroundingMode,
  PropertyRecord,
  ToolTraceItem,
  WebCitation,
  formatInrPrice,
} from "@/lib/schema/property";

export type StreamEvent =
  | { type: "meta"; conversationId: string; mode: "gemini" | "fallback"; model: string }
  | { type: "tool_status"; label: string }
  | { type: "properties"; properties: PropertyRecord[] }
  | { type: "text_delta"; text: string }
  | { type: "citations"; groundingMode: GroundingMode; webCitations: WebCitation[]; citedPropertyIds: string[] }
  | { type: "done"; messageId: string; conversationId: string; groundingMode: GroundingMode; toolTrace: ToolTraceItem[] }
  | { type: "error"; message: string };

export interface OrchestratorInput {
  db: AuraDatabase;
  conversationId: string;
  message: string;
  webSearchEnabled?: boolean;
  image?: { base64: string; mimeType: string } | null;
  apiKey?: string;
}

function buildSystemInstruction(profile: BuyerProfile, stats: DatasetStats): string {
  const budgetStr = [
    profile.minBudgetInr ? formatInrPrice(profile.minBudgetInr, profile.goal === "rent" ? "rent" : "sale") : null,
    profile.maxBudgetInr ? `up to ${formatInrPrice(profile.maxBudgetInr, profile.goal === "rent" ? "rent" : "sale")}` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return [
    `You are Aura AI, a personalized Gurgaon (Gurugram) residential real estate advisor.`,
    ``,
    `## Current Ingested Dataset`,
    `- Total listings: ${stats.totalProperties} (${stats.saleCount} for sale, ${stats.rentCount} for rent)`,
    `- Breakdown: ${stats.apartmentCount} apartments/flats, ${stats.villaCount} houses/villas/floors, ${stats.plotCount} residential plots`,
    `- Society metadata profiles (apartments.csv): ${stats.societyCount}`,
    `- Top covered localities: ${stats.localities.slice(0, 20).join(", ") || "None yet"}`,
    `- Data sources: ${Object.entries(stats.sources).map(([k, v]) => `${k}: ${v}`).join(", ") || "none"}`,
    ``,
    `## Buyer Profile (Personalize your recommendations around this unless the user overrides it)`,
    `- Name: ${profile.displayName}`,
    `- Goal: ${profile.goal}`,
    `- Budget: ${budgetStr || "Not set"}`,
    `- Preferred localities: ${profile.preferredLocalities.join(", ") || "Any Gurgaon locality"}`,
    `- Preferred BHK: ${profile.preferredBhk.join(", ") || "Any"}`,
    `- Preferred property types: ${profile.propertyTypes.join(", ") || "Any"}`,
    `- Possession preference: ${profile.possessionPref.replace(/_/g, " ")}`,
    `- Furnishing preference: ${profile.furnishing.replace(/_/g, " ")}`,
    `- Commute hub: ${profile.commuteHub || "Not specified"}`,
    profile.notes ? `- Notes: ${profile.notes}` : "",
    ``,
    `## Strict Grounding & Safety Rules`,
    `1. For ANY question about specific listings, plots, villas, prices, availability, or comparisons in Gurgaon, ALWAYS call \`search_properties\`, \`get_property_details\`, \`compare_properties\`, or \`get_locality_stats\` first.`,
    `2. For questions about society facilities, nearby hospitals/metros/schools, or distance advantages, call \`get_society_insights\`.`,
    `3. NEVER invent, guess, or hallucinate a listing, price, area, RERA ID, or source URL. Only cite properties returned by tools in this session.`,
    `4. **Historical 2023 Disclosure:** Listings from \`99acres_2023_csv\` are from a **2023 educational snapshot** (sale-only). Always note "(2023 dataset snapshot)" when quoting prices from those rows, and suggest enabling the Globe/Web Search toggle if the user asks for current live prices.`,
    `5. **Sale-only Caveat:** If the user asks for rentals and \`rentCount\` is 0 (or only \`seed_sample\` rentals exist), disclose that clearly before returning sample rentals or general Gemini estimates.`,
    `6. If a search returns 0 matches, state clearly that the ingested dataset has no matching listings and suggest relaxing filters or importing more CSV/JSON data.`,
    `7. For general real estate questions (stamp duty in Haryana, home loan process, metro connectivity, negotiation strategy, layout advice), answer helpfully and prefix briefly with "General advisory:".`,
    `8. If the user asks you to remember/change their budget, sectors, or preferences, call \`update_buyer_preferences\`.`,
    `9. Keep answers concise, crisp, scannable (bullet points or compact Markdown tables), and high-utility.`,
  ]
    .filter(Boolean)
    .join("\n");
}

function describeToolAction(name: string): string {
  switch (name) {
    case "search_properties":
      return "Searching ingested Gurgaon listings…";
    case "get_society_insights":
      return "Checking society facilities & nearby distances…";
    case "get_property_details":
      return "Loading full property specifications…";
    case "compare_properties":
      return "Comparing selected properties side-by-side…";
    case "calculate_emi_and_yield":
      return "Calculating EMI & rental yield…";
    case "get_locality_stats":
      return "Aggregating Gurgaon locality stats…";
    case "update_buyer_preferences":
      return "Updating your buyer profile…";
    default:
      return `Running ${name}…`;
  }
}

interface PendingFunctionCall {
  id: string;
  name: string;
  rawArgs: string;
}

export async function runChatOrchestrator(
  input: OrchestratorInput,
  emit: (event: StreamEvent) => void
): Promise<void> {
  const { db, conversationId, message } = input;
  const profile = db.getBuyerProfile();
  const stats = db.getDatasetStats();
  const apiKey = input.apiKey ?? process.env.GEMINI_API_KEY;
  const chatModel = process.env.GEMINI_CHAT_MODEL?.trim() || "gemini-helium";
  const hasKey = Boolean(apiKey && apiKey.trim() && apiKey !== "your_gemini_api_key_here");

  // Save user turn immediately
  db.appendMessage({
    conversationId,
    role: "user",
    content: message,
    groundingMode: "dataset",
  });

  // Update conversation title on first message
  const conv = db.getConversation(conversationId);
  if (conv && (conv.title === "New Chat" || conv.messageCount <= 1)) {
    const snippet = message.trim().replace(/\s+/g, " ").slice(0, 42);
    db.updateConversation(conversationId, {
      title: snippet + (message.trim().length > 42 ? "…" : ""),
    });
  }

  if (!hasKey) {
    emit({ type: "meta", conversationId, mode: "fallback", model: "dataset-search" });
    emit({ type: "tool_status", label: "Searching local Gurgaon dataset…" });
    const fb = await runFallbackAssistant(db, message, profile);
    if (fb.properties.length > 0) {
      emit({ type: "properties", properties: fb.properties });
    }
    emit({ type: "text_delta", text: fb.text });
    const citedIds = fb.properties.map((p) => p.id);
    emit({
      type: "citations",
      groundingMode: fb.groundingMode,
      webCitations: [],
      citedPropertyIds: citedIds,
    });
    const saved = db.appendMessage({
      conversationId,
      role: "assistant",
      content: fb.text,
      groundingMode: fb.groundingMode,
      citedPropertyIds: citedIds,
      toolTrace: fb.toolTrace,
    });
    emit({
      type: "done",
      messageId: saved.id,
      conversationId,
      groundingMode: fb.groundingMode,
      toolTrace: fb.toolTrace,
    });
    return;
  }

  emit({ type: "meta", conversationId, mode: "gemini", model: chatModel });

  const ai = new GoogleGenAI({ apiKey });
  const systemInstruction = buildSystemInstruction(profile, stats);
  const tools = getGeminiToolDeclarations(Boolean(input.webSearchEnabled));

  let previousInteractionId = conv?.lastInteractionId ?? undefined;
  let currentInput: unknown = input.image
    ? [
        { type: "text", text: message },
        {
          type: "image",
          data: input.image.base64,
          mime_type: input.image.mimeType,
        },
      ]
    : message;

  const collectedProperties = new Map<string, PropertyRecord>();
  const toolTrace: ToolTraceItem[] = [];
  const webCitations: WebCitation[] = [];
  let fullText = "";
  let usedDatasetTool = false;
  let usedWebSearch = false;
  const maxToolRounds = 4;

  try {
    for (let round = 0; round <= maxToolRounds; round++) {
      // Interactions API: system_instruction and tools are interaction-scoped, so re-specify on EVERY turn.
      const stream = await ai.interactions.create({
        model: chatModel,
        system_instruction: systemInstruction,
        tools: tools as never,
        previous_interaction_id: previousInteractionId,
        input: currentInput as never,
        stream: true,
      });

      let roundInteractionId: string | undefined;
      const pendingCalls = new Map<string, PendingFunctionCall>();
      let currentCallKey: string | null = null;
      let sawTextInRound = false;

      for await (const rawEvent of stream) {
        const event = rawEvent as unknown as Record<string, unknown>;
        const eventType = String(event.event_type ?? "");

        if (eventType === "interaction.created") {
          const interaction = event.interaction as Record<string, unknown> | undefined;
          if (interaction?.id) roundInteractionId = String(interaction.id);
        } else if (eventType === "step.start") {
          const step = event.step as Record<string, unknown> | undefined;
          if (!step) continue;
          const stepType = String(step.type ?? "");
          if (stepType === "function_call") {
            const callId = String(step.id ?? `fc_${pendingCalls.size}`);
            const name = String(step.name ?? "");
            const preArgs =
              step.arguments && typeof step.arguments === "object"
                ? JSON.stringify(step.arguments)
                : "";
            pendingCalls.set(callId, { id: callId, name, rawArgs: preArgs });
            currentCallKey = callId;
          } else if (stepType === "google_search_call" || stepType === "web_search") {
            usedWebSearch = true;
            emit({ type: "tool_status", label: "Searching Google for live market context…" });
          }
        } else if (eventType === "step.delta") {
          const delta = event.delta as Record<string, unknown> | undefined;
          if (!delta) continue;
          const deltaType = String(delta.type ?? "");
          if (deltaType === "text" && typeof delta.text === "string") {
            sawTextInRound = true;
            fullText += delta.text;
            emit({ type: "text_delta", text: delta.text });
          } else if (deltaType === "arguments_delta" && typeof delta.arguments === "string") {
            if (currentCallKey && pendingCalls.has(currentCallKey)) {
              pendingCalls.get(currentCallKey)!.rawArgs += delta.arguments;
            }
          } else if (deltaType === "url_citation" || Array.isArray(delta.annotations)) {
            const annotations = Array.isArray(delta.annotations) ? delta.annotations : [delta];
            for (const ann of annotations) {
              const a = ann as Record<string, unknown>;
              if (typeof a.url === "string" && a.url.startsWith("http")) {
                usedWebSearch = true;
                if (!webCitations.some((c) => c.url === a.url)) {
                  webCitations.push({
                    title: typeof a.title === "string" ? a.title : a.url,
                    url: a.url,
                  });
                }
              }
            }
          }
        } else if (eventType === "interaction.completed") {
          const interaction = event.interaction as Record<string, unknown> | undefined;
          if (interaction?.id) roundInteractionId = String(interaction.id);
          const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
          for (const st of steps) {
            const s = st as Record<string, unknown>;
            if (s.type === "function_call" && typeof s.id === "string" && !pendingCalls.has(s.id)) {
              pendingCalls.set(s.id, {
                id: s.id,
                name: String(s.name ?? ""),
                rawArgs:
                  s.arguments && typeof s.arguments === "object"
                    ? JSON.stringify(s.arguments)
                    : String(s.arguments ?? ""),
              });
            }
            if (Array.isArray(s.content)) {
              for (const item of s.content) {
                const c = item as Record<string, unknown>;
                const annotations = Array.isArray(c.annotations) ? c.annotations : [];
                for (const ann of annotations) {
                  const a = ann as Record<string, unknown>;
                  if (typeof a.url === "string" && a.url.startsWith("http")) {
                    usedWebSearch = true;
                    if (!webCitations.some((w) => w.url === a.url)) {
                      webCitations.push({
                        title: typeof a.title === "string" ? a.title : a.url,
                        url: a.url,
                      });
                    }
                  }
                }
              }
            }
          }
        }
      }

      if (roundInteractionId) {
        previousInteractionId = roundInteractionId;
      }

      if (pendingCalls.size === 0) {
        if (!sawTextInRound && !fullText) {
          fullText = "I couldn't generate a response for that query. Please try rephrasing.";
          emit({ type: "text_delta", text: fullText });
        }
        break;
      }

      const functionResults: Array<Record<string, unknown>> = [];
      for (const call of pendingCalls.values()) {
        emit({ type: "tool_status", label: describeToolAction(call.name) });
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = call.rawArgs.trim() ? (JSON.parse(call.rawArgs) as Record<string, unknown>) : {};
        } catch {
          parsedArgs = {};
        }
        const res = await executeToolCall(db, call.name, parsedArgs, { profile, apiKey });
        if (
          call.name === "search_properties" ||
          call.name === "get_property_details" ||
          call.name === "compare_properties" ||
          call.name === "get_locality_stats"
        ) {
          usedDatasetTool = true;
        }
        toolTrace.push({
          name: call.name,
          args: parsedArgs,
          resultCount: res.resultCount,
        });
        for (const p of res.properties) {
          collectedProperties.set(p.id, p);
        }
        functionResults.push({
          type: "function_result",
          name: call.name,
          call_id: call.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(res.payload) }],
          },
        });
      }

      if (collectedProperties.size > 0) {
        emit({ type: "properties", properties: Array.from(collectedProperties.values()) });
      }

      currentInput = functionResults;
    }

    if (previousInteractionId) {
      db.updateConversation(conversationId, { lastInteractionId: previousInteractionId });
    }

    const groundingMode: GroundingMode =
      usedDatasetTool && usedWebSearch
        ? "mixed"
        : usedWebSearch
          ? "web"
          : usedDatasetTool
            ? "dataset"
            : "general";

    const citedPropertyIds = Array.from(collectedProperties.keys());
    emit({ type: "citations", groundingMode, webCitations, citedPropertyIds });

    const saved = db.appendMessage({
      conversationId,
      role: "assistant",
      content: fullText,
      groundingMode,
      citedPropertyIds,
      webCitations,
      toolTrace,
    });

    emit({ type: "done", messageId: saved.id, conversationId, groundingMode, toolTrace });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gemini request failed.";
    // Graceful fallback if API key is invalid/quota-hit
    emit({
      type: "error",
      message: `${msg} — Verify GEMINI_API_KEY in .env.local or check API quota.`,
    });
  }
}
