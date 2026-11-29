"use server";

import { revalidatePath } from "next/cache";
import { can, requirePermission } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { logActivity } from "@/lib/activity";
import { ensureParentUser } from "@/lib/notify";
import { allBatches, batchShort } from "@/lib/batches";
import { maskMobile, normalizeMobile, sessionYearFor, type Board } from "@/lib/ids";
import { todayIst } from "@/lib/format";
import { ledgerRowsFor } from "@/lib/fee-plan-form";
import { CONSENT_VERSION, recordIdChange } from "@/lib/students";
import { readImportRows, sortImportRows, type ImportRow } from "@/lib/student-import";
import { readSheets } from "@/lib/sheet-read";
import { getT } from "@/lib/i18n/server";
import type { DictKey } from "@/lib/i18n";
import type { GuardianRelation, Student } from "@/lib/types";

export type PreviewRow = ImportRow & { batchLabel: string; /** Shown numbers (masked when this login may not see numbers). */ shownMobiles: string[] };
export type BatchChoice = { id: string; board: Board; cls: number; label: string };
export type PreviewResult = { ok: true; rows: PreviewRow[]; batches: BatchChoice[]; fileName: string } | { ok: false; message: string };

const MAX_FILE = 5 * 1024 * 1024;
const MAX_ROWS = 2000;

/** Step 1: read the file, clean every row, find repeats and students already in the app, sort. Nothing is saved. */
export async function previewImport(form: FormData): Promise<PreviewResult> {
  const viewer = await requirePermission("students.edit");
  const { t } = await getT();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, message: t("students.import.err.noFile") };
  if (file.size > MAX_FILE) return { ok: false, message: t("students.import.err.big") };
  if (!/\.(xlsx|csv)$/i.test(file.name)) return { ok: false, message: t("students.import.err.type") };

  let sheets: string[][][];
  try {
    sheets = await readSheets(file);
  } catch {
    return { ok: false, message: t("students.import.err.read") };
  }
  const batches = await allBatches();
  // The first sheet that has a "Name" heading.
  let read: ReturnType<typeof readImportRows> | null = null;
  for (const table of sheets) {
    const r = readImportRows(table, batches);
    if (!r.missingHeader) {
      read = r;
      break;
    }
  }
  if (!read) return { ok: false, message: t("students.import.err.header") };
  if (!read.rows.length) return { ok: false, message: t("students.import.err.empty") };
  if (read.rows.length > MAX_ROWS) return { ok: false, message: t("students.import.err.tooMany", { n: MAX_ROWS }) };

  // Already in the app: same name and one of the same numbers.
  const mobiles = [...new Set(read.rows.flatMap((r) => r.guardians.map((g) => g.mobile)))];
  const known = new Map<string, { name: string; code: string | null }[]>();
  for (let i = 0; i < mobiles.length; i += 300) {
    const { data } = await adminClient()
      .from("guardians")
      .select("mobile, students!inner(name, code, status)")
      .in("mobile", mobiles.slice(i, i + 300))
      .neq("students.status", "left");
    for (const g of (data ?? []) as unknown as { mobile: string; students: { name: string; code: string | null } }[]) {
      known.set(g.mobile, [...(known.get(g.mobile) ?? []), g.students]);
    }
  }
  const seeNumbers = can(viewer, "students.contacts");
  const bmap = new Map(batches.map((b) => [b.id, b]));
  const rows: PreviewRow[] = read.rows.map((r) => {
    const already = r.guardians.flatMap((g) => known.get(g.mobile) ?? []).find((s) => s.name.toLowerCase() === r.name.toLowerCase());
    const b = r.batchId ? bmap.get(r.batchId) : undefined;
    return {
      ...r,
      duplicateOf: already ? `app:${already.code ?? already.name}` : r.duplicateOf,
      batchLabel: b ? batchShort(b) : "",
      shownMobiles: r.guardians.map((g) => (seeNumbers ? g.mobile : maskMobile(g.mobile))),
    };
  });
  return {
    ok: true,
    fileName: file.name,
    rows: sortImportRows(rows),
    batches: batches.map((b) => ({ id: b.id, board: b.board, cls: b.class, label: batchShort(b) })),
  };
}

export type ImportInput = {
  line: number;
  name: string;
  board: Board;
  cls: number;
  batchId: string;
  school: string | null;
  guardians: { relation: GuardianRelation; name: string | null; mobile: string }[];
  login: GuardianRelation;
  email: string | null;
  monthlyFee: number;
  dueDay: number;
};
export type ImportResult = { line: number; ok: boolean; code?: string | null; message?: string };

const RELATIONS: GuardianRelation[] = ["father", "mother", "guardian", "alternate"];

/**
 * Step 2 (in small groups, in the sorted order, so roll numbers follow it):
 * registers each student like the Register button does: roll number, ID,
 * parents' numbers and login, consent, this month's fee row.
 */
export async function importStudents(rows: ImportInput[], consentBy: string): Promise<ImportResult[]> {
  const viewer = await requirePermission("students.edit");
  const { t } = await getT();
  const db = adminClient();
  const batches = new Map((await allBatches()).map((b) => [b.id, b]));
  const session = sessionYearFor(new Date());
  const by = consentBy.trim().slice(0, 120) || viewer.user.name;
  const out: ImportResult[] = [];
  const fail = (line: number, key: DictKey) => out.push({ line, ok: false, message: t(key) });

  for (const r of rows.slice(0, 50)) {
    // Checked again here: the browser's copy is not trusted.
    const name = String(r.name ?? "").trim().slice(0, 120);
    const batch = batches.get(String(r.batchId ?? ""));
    const guardians = (Array.isArray(r.guardians) ? r.guardians : [])
      .map((g) => ({ relation: g.relation, name: g.name ? String(g.name).slice(0, 120) : null, mobile: normalizeMobile(String(g.mobile ?? "")) }))
      .filter((g): g is { relation: GuardianRelation; name: string | null; mobile: string } => Boolean(g.mobile) && RELATIONS.includes(g.relation))
      .filter((g, i, all) => all.findIndex((x) => x.mobile === g.mobile || x.relation === g.relation) === i);
    if (name.length < 2) {
      fail(r.line, "students.import.err.name");
      continue;
    }
    if (!batch || batch.board !== r.board || batch.class !== r.cls) {
      fail(r.line, "students.import.err.batch");
      continue;
    }
    if (!guardians.length) {
      fail(r.line, "students.import.err.mobile");
      continue;
    }
    const login = guardians.find((g) => g.relation === r.login)?.relation ?? guardians[0].relation;
    const email = r.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email) ? r.email.toLowerCase().slice(0, 160) : null;
    const fee = Number.isFinite(Number(r.monthlyFee)) && Number(r.monthlyFee) > 0 && Number(r.monthlyFee) <= 1_00_000 ? Number(r.monthlyFee) : 0;
    const dueDay = Number(r.dueDay) >= 1 && Number(r.dueDay) <= 28 ? Math.round(Number(r.dueDay)) : 5;

    // Pressed Import twice, or the same student in two files: not made again.
    const { data: same } = await db
      .from("guardians")
      .select("students!inner(id, name, code)")
      .in("mobile", guardians.map((g) => g.mobile))
      .ilike("students.name", name.replace(/[\\%_]/g, (c) => `\\${c}`))
      .neq("students.status", "left")
      .limit(1)
      .maybeSingle<{ students: { code: string | null } }>();
    if (same) {
      out.push({ line: r.line, ok: false, code: same.students.code, message: t("students.import.already", { code: same.students.code ?? "" }) });
      continue;
    }

    const names = Object.fromEntries(guardians.map((g) => [g.relation, g.name]));
    const { data: student, error } = await db
      .from("students")
      .insert({
        name,
        board: batch.board,
        current_class: batch.class,
        session_year: session,
        school: r.school ? String(r.school).slice(0, 120) : null,
        batch_id: batch.id,
        father_name: names.father ?? null,
        mother_name: names.mother ?? null,
        guardian_name: names.guardian ?? null,
        email,
        monthly_fee: fee,
        fee_plan: "monthly",
        fee_due_day: dueDay,
        status: "draft",
        created_by: viewer.user.id,
      })
      .select("*")
      .single<Student>();
    if (error || !student) {
      fail(r.line, "students.msg.saveFailed");
      continue;
    }
    await db.from("guardians").insert(guardians.map((g) => ({ student_id: student.id, relation: g.relation, name: g.name, mobile: g.mobile, is_login_number: g.relation === login })));
    await db.from("consents").insert({ student_id: student.id, text_version: CONSENT_VERSION, given_by: `${by} (bulk import)`, recorded_by: viewer.user.id });
    const { data: roll, error: rollError } = await db.rpc("allocate_roll");
    if (rollError || typeof roll !== "number") {
      fail(r.line, "students.msg.rollFailed");
      continue;
    }
    const { data: reg } = await db
      .from("students")
      .update({ roll_number: roll, status: "active", admission_session: session })
      .eq("id", student.id)
      .select("*")
      .single<Student>();
    if (!reg) {
      fail(r.line, "students.msg.registerFailed");
      continue;
    }
    await recordIdChange(reg);
    const loginG = guardians.find((g) => g.relation === login)!;
    await ensureParentUser(loginG.mobile, loginG.name ?? "Parent");
    const ledger = ledgerRowsFor(reg.id, { fee_plan: "monthly", monthly_fee: fee, fee_due_day: dueDay, total_fee: null, fee_schedule: [] }, todayIst());
    if (ledger.length) await db.from("fees_ledger").upsert(ledger, { onConflict: "student_id,month", ignoreDuplicates: true });
    await logActivity(viewer, "student.register", { type: "student", id: reg.id }, { code: reg.code, name: reg.name, bulk_import: true });
    out.push({ line: r.line, ok: true, code: reg.code });
  }
  revalidatePath("/students");
  return out;
}
