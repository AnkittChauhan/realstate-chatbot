import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db/sqlite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateConversationSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
});

export async function GET() {
  const db = getDb();
  return NextResponse.json({ conversations: db.listConversations() });
}

export async function POST(req: NextRequest) {
  let body: unknown = {};
  try {
    const raw = await req.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = CreateConversationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid title." }, { status: 400 });
  }
  const db = getDb();
  const conversation = db.createConversation(parsed.data.title ?? "New Chat");
  return NextResponse.json({ conversation }, { status: 201 });
}
