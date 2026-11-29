import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { saveGatewayState } from "@/lib/wa";
import { isGateway } from "../auth";

const Body = z.object({
  state: z.enum(["connected", "qr", "starting", "logged_out"]),
  number: z.string().max(40).nullish(),
  qr: z.string().max(2000).nullish(),
});

/** The gateway reports how it is: waiting for a QR scan, connected (and with which number), logged out. */
export async function POST(req: NextRequest) {
  if (!(await isGateway(req))) return NextResponse.json({ error: "wrong key" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await saveGatewayState({ state: parsed.data.state, number: parsed.data.number ?? null, qr: parsed.data.state === "qr" ? (parsed.data.qr ?? null) : null });
  return NextResponse.json({ ok: true });
}
