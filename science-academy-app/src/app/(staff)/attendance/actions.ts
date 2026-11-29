"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { can, canSeeBatch, staffForApi } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { logActivity } from "@/lib/activity";
import { notify, parentUserOf, type NewNotification } from "@/lib/notify";
import { dateLabel, todayIst } from "@/lib/format";
import { cancelWhatsApp, queueWhatsApp, waText, type WaItem } from "@/lib/wa";
import { canChangeRow, isIsoDate } from "@/lib/attendance";
import { getT } from "@/lib/i18n/server";
import { all, type Params } from "@/lib/i18n";
import type { AttendanceRow, AttendanceStatus, Student } from "@/lib/types";

export type SaveState = { ok: boolean; message: string } | null;

const Entries = z.record(z.string().uuid(), z.enum(["P", "A", "L"]));

/**
 * Saves a batch's attendance for one day. New and recent rows need "Mark
 * attendance"; rows saved more than 24 hours ago are locked and need
 * "Correct attendance" (each correction is logged with old → new).
 */
export async function saveAttendance(_prev: SaveState, form: FormData): Promise<SaveState> {
  const viewer = await staffForApi();
  const { t } = await getT();
  if (!viewer) return { ok: false, message: t("academics.loginAgain") };
  const batchId = String(form.get("batchId") ?? "");
  const date = String(form.get("date") ?? "");
  const note = String(form.get("note") ?? "").trim().slice(0, 1000);
  if (!isIsoDate(date) || date > todayIst()) return { ok: false, message: t("academics.att.futureDate") };
  if (!canSeeBatch(viewer, batchId)) return { ok: false, message: t("academics.att.notYourBatch") };
  const canMark = can(viewer, "attendance.mark");
  const canCorrect = can(viewer, "attendance.correct");
  if (!canMark && !canCorrect) return { ok: false, message: t("academics.att.cannotMark") };

  let entries: Record<string, AttendanceStatus>;
  try {
    entries = Entries.parse(JSON.parse(String(form.get("entries") ?? "{}")));
  } catch {
    return { ok: false, message: t("academics.att.cannotRead") };
  }

  const db = adminClient();
  const { data: studentData } = await db.from("students").select("id, name, code").eq("batch_id", batchId).eq("status", "active");
  const students = (studentData ?? []) as Pick<Student, "id" | "name" | "code">[];
  const inBatch = new Map(students.map((s) => [s.id, s]));
  const ids = Object.keys(entries).filter((id) => inBatch.has(id));
  const { data: existingData } = ids.length
    ? await db.from("attendance").select("*").in("student_id", ids).eq("date", date)
    : { data: [] };
  const existing = new Map(((existingData ?? []) as AttendanceRow[]).map((r) => [r.student_id, r]));

  const now = new Date();
  const inserts: Record<string, unknown>[] = [];
  const updates: { id: string; status: AttendanceStatus; studentId: string }[] = [];
  const corrections: { student: string; code: string | null; from: AttendanceStatus; to: AttendanceStatus }[] = [];
  let refused = 0;
  for (const id of ids) {
    const status = entries[id];
    const row = existing.get(id) ?? null;
    if (row && row.status === status) continue;
    if (!canChangeRow(row, canMark, canCorrect, now)) {
      refused++;
      continue;
    }
    if (!row) {
      inserts.push({ student_id: id, batch_id: batchId, date, status, marked_by: viewer.user.id });
    } else {
      updates.push({ id: row.id, status, studentId: id });
      if (Date.parse(row.locked_at) <= now.getTime()) {
        const s = inBatch.get(id)!;
        corrections.push({ student: s.name, code: s.code, from: row.status, to: status });
      }
    }
  }

  if (inserts.length) {
    const { error } = await db.from("attendance").insert(inserts);
    if (error) return { ok: false, message: t("academics.att.saveConflict") };
  }
  for (const u of updates) {
    // Locked rows stay locked; marked_by keeps who first marked the day.
    await db.from("attendance").update({ status: u.status }).eq("id", u.id);
  }

  if (canMark || canCorrect) {
    if (note) {
      await db.from("attendance_notes").upsert({ batch_id: batchId, date, note, written_by: viewer.user.id });
    } else if (form.has("note")) {
      await db.from("attendance_notes").delete().eq("batch_id", batchId).eq("date", date);
    }
  }

  const fresh = inserts.length + updates.length - corrections.length;
  if (fresh > 0) {
    const count = (s: AttendanceStatus) => ids.filter((id) => entries[id] === s).length;
    await logActivity(viewer, "attendance.save", { type: "batch", id: batchId }, { date, present: count("P"), absent: count("A"), late: count("L"), changed: fresh });
  }
  if (corrections.length) {
    await logActivity(viewer, "attendance.correct", { type: "batch", id: batchId }, { date, changes: corrections });
  }

  // Today's absent / late: the parent hears about it (app + WhatsApp, after 10 minutes
  // so a quick correction can take it back). Corrected to present: taken back.
  if (date === todayIst()) {
    const changed = [
      ...inserts.map((r) => ({ studentId: String(r.student_id), status: r.status as AttendanceStatus })),
      ...updates.map((u) => ({ studentId: u.studentId, status: u.status })),
    ];
    await parentAttendanceAlerts(changed, inBatch, date);
  }

  revalidatePath("/attendance");
  revalidatePath(`/attendance/${batchId}`);
  const saved = inserts.length + updates.length;
  if (refused) {
    return { ok: saved > 0, message: t("academics.att.savedWithLocked", { saved, refused }) };
  }
  return {
    ok: true,
    message: saved ? t("academics.att.saved", { n: saved }) : note ? t("academics.att.noteSaved") : t("academics.nothingChanged"),
  };
}

/** Sends the ready attendance message privately to the student's parent login. */
export async function sendAttendanceAlert(_prev: SaveState, form: FormData): Promise<SaveState> {
  const viewer = await staffForApi();
  const { t } = await getT();
  if (!viewer || !can(viewer, "students.view")) return { ok: false, message: t("academics.att.notAllowed") };
  const studentId = String(form.get("studentId") ?? "");
  const message = String(form.get("message") ?? "").trim().slice(0, 600);
  if (!message) return { ok: false, message: t("academics.att.emptyMessage") };
  const { data: s } = await adminClient().from("students").select("id, batch_id, name").eq("id", studentId).maybeSingle<Pick<Student, "id" | "batch_id" | "name">>();
  if (!s || !canSeeBatch(viewer, s.batch_id)) return { ok: false, message: t("academics.att.studentNotFound") };
  const parent = await parentUserOf(s.id);
  // The ready message comes with its kind and values; if staff did not edit it, it is sent in the parent's language.
  const kind = String(form.get("kind") ?? "");
  const original = String(form.get("original") ?? "").trim();
  let params: Params = {};
  try {
    params = JSON.parse(String(form.get("params") ?? "{}")) as Params;
  } catch {
    params = {};
  }
  const unedited = (kind === "streak" || kind === "low") && message === original.slice(0, 600);
  if (!parent) return { ok: false, message: t("academics.att.noLogin") };
  await notify([
    {
      userId: parent.id,
      kind: "attendance",
      title: all("academics.att.alertTitle", { name: s.name }),
      // Unedited ready message: each parent reads it in their own language.
      body: unedited ? all(kind === "streak" ? "academics.att.msgStreak" : "academics.att.msgLow", params) : message,
      link: "/parent/notifications",
      dedupeKey: `attendance-alert-${s.id}-${todayIst()}`,
    },
  ]);
  await logActivity(viewer, "attendance.alert", { type: "student", id: s.id }, {});
  return { ok: true, message: t("academics.att.sentToParent") };
}

/** Absent / late today → the parent's login (bell, phone) and WhatsApp; anything else takes those back. */
async function parentAttendanceAlerts(
  changed: { studentId: string; status: AttendanceStatus }[],
  students: Map<string, Pick<Student, "id" | "name" | "code">>,
  date: string,
): Promise<void> {
  if (!changed.length) return;
  const db = adminClient();
  const when = dateLabel(date);
  const items: NewNotification[] = [];
  const wa: WaItem[] = [];
  const takeBack: string[] = [];
  for (const c of changed) {
    const s = students.get(c.studentId);
    if (!s) continue;
    const keys = (["A", "L"] as const).map((st) => `att-${s.id}-${date}-${st}`);
    // Whatever it was before is no longer true.
    takeBack.push(...keys.filter((k) => !k.endsWith(`-${c.status}`)));
    if (c.status !== "A" && c.status !== "L") continue;
    const parent = await parentUserOf(s.id);
    if (!parent) continue;
    const key = `att-${s.id}-${date}-${c.status}`;
    items.push({
      userId: parent.id,
      kind: "attendance",
      title: all(c.status === "A" ? "core.att.notifAbsent" : "core.att.notifLate", { name: s.name }),
      body: when,
      link: "/parent/notifications",
      dedupeKey: key,
    });
    wa.push({
      kind: c.status === "A" ? "absent" : "late",
      mobile: parent.mobile,
      text: waText(parent.language, c.status === "A" ? "core.wa.absent" : "core.wa.late", { name: s.name, date: when }),
      dedupeKey: key,
      studentId: s.id,
      delayMinutes: 10,
    });
  }
  if (takeBack.length) {
    await cancelWhatsApp(takeBack);
    await db.from("notifications").delete().in("dedupe_key", takeBack);
  }
  await notify(items);
  await queueWhatsApp(wa);
}
