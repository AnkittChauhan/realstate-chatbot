import { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db/sqlite";
import { runChatOrchestrator, StreamEvent } from "@/lib/ai/orchestrator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ChatRequestSchema = z.object({
  conversationId: z.string().min(1).optional(),
  message: z.string().trim().min(1).max(4000),
  webSearchEnabled: z.boolean().optional().default(false),
  image: z
    .object({
      base64: z.string().min(10).max(15_000_000),
      mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    })
    .nullable()
    .optional(),
});

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({ error: "Invalid chat request.", details: parsed.error.flatten() }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const db = getDb();
  let conversationId = parsed.data.conversationId;
  if (!conversationId || !db.getConversation(conversationId)) {
    const conv = db.createConversation("New Chat");
    conversationId = conv.id;
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: StreamEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // Client disconnected
        }
      };

      try {
        await runChatOrchestrator(
          {
            db,
            conversationId,
            message: parsed.data.message,
            webSearchEnabled: parsed.data.webSearchEnabled,
            image: parsed.data.image ?? null,
          },
          send
        );
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : "Unexpected chat server error.",
        });
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
