import "server-only";
import { randomBytes } from "node:crypto";
import { adminClient } from "./supabase/admin";
import { asLang, translator, type DictKey } from "./i18n";

/**
 * WhatsApp from the academy's own number. The app never talks to WhatsApp
 * itself: messages go into an outbox (whatsapp_messages, status "queued") and
 * the gateway program on the academy's always-on computer picks them up,
 * sends them slowly, and reports back (see whatsapp-gateway/README.md).
 */
export const WA_KINDS = ["absent", "late", "exam", "notice", "fees", "result"] as const;
export type WaKind = (typeof WA_KINDS)[number];
const DEFAULT_ON: Record<WaKind, boolean> = { absent: true, late: true, exam: true, notice: true, fees: true, result: false };

/** Messages older than this are not sent any more (yesterday's "absent" is no use). */
export const WA_MAX_AGE_HOURS = 20;

export async function waKinds(): Promise<Record<WaKind, boolean>> {
  const { data } = await adminClient().from("app_settings").select("key, value").like("key", "wa.kind.%");
  const out = { ...DEFAULT_ON };
  for (const r of (data ?? []) as { key: string; value: string }[]) {
    const k = r.key.slice("wa.kind.".length) as WaKind;
    if (k in out) out[k] = r.value === "on";
  }
  return out;
}

export async function setWaKind(kind: WaKind, on: boolean): Promise<void> {
  await adminClient().from("app_settings").upsert({ key: `wa.kind.${kind}`, value: on ? "on" : "off", updated_at: new Date().toISOString() });
}

export type WaItem = {
  kind: WaKind | "test";
  mobile: string;
  text: string;
  /** Same key is only ever queued once. */
  dedupeKey: string;
  studentId?: string | null;
  ledgerId?: string | null;
  /** Wait before sending (e.g. 10 minutes for "absent", so a quick correction can cancel it). */
  delayMinutes?: number;
};

/** Puts messages in the outbox (kinds switched off by Admin are skipped). Returns how many were queued. */
export async function queueWhatsApp(items: WaItem[]): Promise<number> {
  if (!items.length) return 0;
  const on = await waKinds().catch(() => DEFAULT_ON);
  const rows = items
    .filter((i) => i.kind === "test" || on[i.kind])
    .filter((i) => /^[6-9]\d{9}$/.test(i.mobile) && i.text.trim())
    .map((i) => ({
      kind: i.kind,
      to_mobile: i.mobile,
      body: i.text.trim().slice(0, 1500),
      dedupe_key: i.dedupeKey,
      student_id: i.studentId ?? null,
      ledger_id: i.ledgerId ?? null,
      status: "queued",
      send_after: new Date(Date.now() + (i.delayMinutes ?? 0) * 60_000).toISOString(),
    }));
  if (!rows.length) return 0;
  const { data, error } = await adminClient().from("whatsapp_messages").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id");
  if (error) {
    // Outbox not set up yet (SQL not run): WhatsApp is simply off.
    console.error("queueWhatsApp", error.message);
    return 0;
  }
  return data?.length ?? 0;
}

/** Takes back messages that were not sent yet (e.g. "absent" corrected to present). */
export async function cancelWhatsApp(dedupeKeys: string[]): Promise<void> {
  if (!dedupeKeys.length) return;
  await adminClient().from("whatsapp_messages").update({ status: "cancelled" }).in("dedupe_key", dedupeKeys).eq("status", "queued");
  // A cancelled key may be queued again later (e.g. marked absent again).
  await adminClient().from("whatsapp_messages").update({ dedupe_key: null }).in("dedupe_key", dedupeKeys).eq("status", "cancelled");
}

/** The gateway's key (made on first use, shown to Admin to paste into the gateway). */
export async function gatewayKey(): Promise<string> {
  const db = adminClient();
  const { data } = await db.from("app_secrets").select("value").eq("key", "wa_gateway_key").maybeSingle<{ value: string }>();
  if (data?.value) return data.value;
  const key = randomBytes(24).toString("base64url");
  await db.from("app_secrets").upsert({ key: "wa_gateway_key", value: key }, { onConflict: "key", ignoreDuplicates: true });
  const { data: again } = await db.from("app_secrets").select("value").eq("key", "wa_gateway_key").maybeSingle<{ value: string }>();
  return again?.value ?? key;
}

export async function newGatewayKey(): Promise<string> {
  const key = randomBytes(24).toString("base64url");
  await adminClient().from("app_secrets").upsert({ key: "wa_gateway_key", value: key });
  return key;
}

export type GatewayState = {
  state: "connected" | "qr" | "starting" | "logged_out" | "unknown";
  number: string | null;
  qr: string | null;
  seenAt: string | null;
  /** Checked in within the last 3 minutes. */
  running: boolean;
};

const isRecent = (at: string | null) => Boolean(at && Date.now() - new Date(at).getTime() <= 3 * 60_000);

export async function gatewayState(): Promise<GatewayState> {
  const { data } = await adminClient().from("app_settings").select("value, updated_at").eq("key", "wa.gateway").maybeSingle<{ value: string; updated_at: string }>();
  if (!data) return { state: "unknown", number: null, qr: null, seenAt: null, running: false };
  try {
    const v = JSON.parse(data.value) as { state?: GatewayState["state"]; number?: string | null; qr?: string | null };
    return { state: v.state ?? "unknown", number: v.number ?? null, qr: v.qr ?? null, seenAt: data.updated_at, running: isRecent(data.updated_at) };
  } catch {
    return { state: "unknown", number: null, qr: null, seenAt: data.updated_at, running: isRecent(data.updated_at) };
  }
}

export async function saveGatewayState(v: { state: string; number?: string | null; qr?: string | null }): Promise<void> {
  await adminClient()
    .from("app_settings")
    .upsert({ key: "wa.gateway", value: JSON.stringify({ state: v.state, number: v.number ?? null, qr: v.qr ?? null }), updated_at: new Date().toISOString() });
}

/** Last check-in only (the gateway asks for work every few seconds). */
export async function touchGateway(): Promise<void> {
  await adminClient().from("app_settings").update({ updated_at: new Date().toISOString() }).eq("key", "wa.gateway");
}

/** A WhatsApp text in the parent's own language. */
export function waText(language: string | null | undefined, key: DictKey, params: Record<string, string | number> = {}): string {
  return translator(asLang(language))(key, params);
}

/** One message to each of these parent logins, in each one's language. */
export async function queueToParents(
  userIds: string[],
  kind: WaKind,
  dedupePrefix: string,
  text: (language: string | null) => string,
): Promise<number> {
  if (!userIds.length) return 0;
  const { data } = await adminClient().from("users").select("id, mobile, language").in("id", userIds).eq("role", "parent");
  const users = (data ?? []) as { id: string; mobile: string; language: string | null }[];
  return queueWhatsApp(users.map((u) => ({ kind, mobile: u.mobile, text: text(u.language), dedupeKey: `${dedupePrefix}-${u.id}` })));
}

/** "Science Academy · CBSE 9 PCB\n<the post>" for a batch group post. */
export function groupPostText(language: string | null, group: string, body: string, hasFile: boolean): string {
  const text = [body.trim(), hasFile ? waText(language, "core.wa.file") : ""].filter(Boolean).join("\n");
  return waText(language, "core.wa.notice", { group, text });
}
