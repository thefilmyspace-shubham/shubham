"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { adminClient } from "@/lib/supabase/admin";
import { normalizeMobile } from "@/lib/ids";
import { WA_KINDS, newGatewayKey, queueWhatsApp, setWaKind, waText } from "@/lib/wa";

export async function saveWaKinds(form: FormData) {
  const viewer = await requirePermission("admin.access");
  for (const k of WA_KINDS) await setWaKind(k, form.get(k) === "on");
  await logActivity(viewer, "access.change", { type: "whatsapp" }, Object.fromEntries(WA_KINDS.map((k) => [k, form.get(k) === "on"])));
  revalidatePath("/admin/whatsapp");
  redirect("/admin/whatsapp?saved=1");
}

export async function sendWaTest(form: FormData) {
  const viewer = await requirePermission("admin.access");
  const mobile = normalizeMobile(String(form.get("mobile") ?? ""));
  if (!mobile) redirect("/admin/whatsapp?error=mobile");
  await queueWhatsApp([{ kind: "test", mobile, text: waText(viewer.user.language, "core.wa.test"), dedupeKey: `test-${Date.now()}` }]);
  revalidatePath("/admin/whatsapp");
  redirect("/admin/whatsapp?test=1");
}

/** Sends the failed ones again (e.g. after the gateway was offline). */
export async function retryWaFailed() {
  await requirePermission("admin.access");
  await adminClient()
    .from("whatsapp_messages")
    .update({ status: "queued", error: null, claimed_at: null, send_after: new Date().toISOString() })
    .eq("status", "failed")
    .gte("created_at", new Date(Date.now() - 20 * 3600_000).toISOString());
  revalidatePath("/admin/whatsapp");
  redirect("/admin/whatsapp");
}

/** A new key: the old config.json stops working (use if it was shared by mistake). */
export async function resetWaKey() {
  const viewer = await requirePermission("admin.access");
  await newGatewayKey();
  await logActivity(viewer, "access.change", { type: "whatsapp" }, { new_gateway_key: true });
  revalidatePath("/admin/whatsapp");
  redirect("/admin/whatsapp?newkey=1");
}
