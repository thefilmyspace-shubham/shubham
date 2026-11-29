import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { adminClient } from "@/lib/supabase/admin";
import { touchGateway, WA_MAX_AGE_HOURS } from "@/lib/wa";
import { isGateway } from "../auth";

/**
 * GET: the gateway asks for messages to send (claims up to `limit`).
 * POST: it reports each one as sent or failed.
 */
export async function GET(req: NextRequest) {
  if (!(await isGateway(req))) return NextResponse.json({ error: "wrong key" }, { status: 401 });
  await touchGateway();
  const db = adminClient();
  const now = new Date();
  // Too old to be useful: not sent any more.
  await db
    .from("whatsapp_messages")
    .update({ status: "skipped", error: "too old" })
    .eq("status", "queued")
    .lt("created_at", new Date(now.getTime() - WA_MAX_AGE_HOURS * 3600_000).toISOString());
  // Claimed but never reported (gateway restarted): back in the queue.
  await db
    .from("whatsapp_messages")
    .update({ status: "queued", claimed_at: null })
    .eq("status", "sending")
    .lt("claimed_at", new Date(now.getTime() - 10 * 60_000).toISOString());
  // limit=0: just checking in (not logged in to WhatsApp yet, or daily limit reached).
  const asked = Number(req.nextUrl.searchParams.get("limit") ?? 5);
  const limit = Math.min(Math.max(Number.isFinite(asked) ? Math.floor(asked) : 5, 0), 20);
  if (limit === 0) return NextResponse.json({ messages: [] });
  const { data: due } = await db
    .from("whatsapp_messages")
    .select("id, to_mobile, body")
    .eq("status", "queued")
    .lte("send_after", now.toISOString())
    .order("created_at")
    .limit(limit);
  const list = (due ?? []) as { id: string; to_mobile: string; body: string | null }[];
  if (list.length) {
    await db
      .from("whatsapp_messages")
      .update({ status: "sending", claimed_at: now.toISOString() })
      .in("id", list.map((m) => m.id))
      .eq("status", "queued");
  }
  return NextResponse.json({ messages: list.map((m) => ({ id: m.id, to: `91${m.to_mobile}`, text: m.body ?? "" })) });
}

const Report = z.object({ id: z.string().uuid(), ok: z.boolean(), error: z.string().max(300).nullish() });

export async function POST(req: NextRequest) {
  if (!(await isGateway(req))) return NextResponse.json({ error: "wrong key" }, { status: 401 });
  const parsed = Report.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const { id, ok, error } = parsed.data;
  await adminClient()
    .from("whatsapp_messages")
    .update(ok ? { status: "sent", sent_at: new Date().toISOString(), error: null } : { status: "failed", error: error ?? "failed" })
    .eq("id", id)
    .eq("status", "sending");
  return NextResponse.json({ ok: true });
}
