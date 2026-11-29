import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { gatewayKey } from "@/lib/wa";

/** The WhatsApp gateway proves itself with the key Admin copied from the WhatsApp page. */
export async function isGateway(req: NextRequest): Promise<boolean> {
  const sent = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!sent) return false;
  const key = await gatewayKey();
  const a = Buffer.from(sent);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}
