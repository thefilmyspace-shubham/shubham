// Bulk import of students from Excel/CSV: reading the sheet, cleaning the
// values and putting the rows in order. Pure (no database), unit tested.

import { normalizeMobile, type Board } from "./ids";
import type { Batch, GuardianRelation } from "./types";

export type ImportField =
  | "name"
  | "board"
  | "class"
  | "batch"
  | "school"
  | "father_name"
  | "father_mobile"
  | "mother_name"
  | "mother_mobile"
  | "guardian_name"
  | "guardian_mobile"
  | "alternate_mobile"
  | "login"
  | "email"
  | "monthly_fee"
  | "due_day";

/** Column headings people actually use (English, Hinglish), letters and digits only, lower case. */
const ALIASES: Record<ImportField, string[]> = {
  name: ["name", "studentname", "student", "studentsname", "nameofstudent", "fullname", "naam", "studentnaam", "bachchekanaam"],
  board: ["board", "boardname", "medium"],
  class: ["class", "std", "standard", "kaksha", "grade", "cls", "classname"],
  batch: ["batch", "batchname", "batchtime", "time", "timing", "section", "group"],
  school: ["school", "schoolname", "vidyalaya"],
  father_name: ["fathername", "father", "fathersname", "pita", "pitakanaam", "fathernaam"],
  father_mobile: ["fathermobile", "fathermobileno", "fatherphone", "fathercontact", "fathernumber", "fatherno", "mobile", "mobileno", "mobilenumber", "phone", "phoneno", "phonenumber", "contact", "contactno", "contactnumber", "whatsapp", "whatsappno", "number", "parentmobile", "parentphone", "parentcontact"],
  mother_name: ["mothername", "mother", "mothersname", "mata", "matakanaam"],
  mother_mobile: ["mothermobile", "mothermobileno", "motherphone", "mothercontact", "mothernumber", "motherno"],
  guardian_name: ["guardianname", "guardian"],
  guardian_mobile: ["guardianmobile", "guardianphone", "guardiancontact", "guardiannumber", "guardianno"],
  alternate_mobile: ["alternatemobile", "alternate", "alternateno", "othermobile", "secondmobile", "mobile2", "phone2", "altmobile", "altno"],
  login: ["login", "loginnumber", "loginof", "loginmobile"],
  email: ["email", "emailid", "mail", "gmail", "parentemail", "emailaddress"],
  monthly_fee: ["fee", "fees", "monthlyfee", "monthlyfees", "feepermonth", "amount", "feeamount"],
  due_day: ["dueday", "duedate", "feedate", "feeday", "feeduedate", "feedueday"],
};

const HEADER_TO_FIELD = new Map<string, ImportField>();
for (const [field, names] of Object.entries(ALIASES) as [ImportField, string[]][]) for (const n of names) HEADER_TO_FIELD.set(n, field);

export function headerField(header: string): ImportField | null {
  const key = header.toLowerCase().replace(/[^a-z0-9]/g, "");
  return HEADER_TO_FIELD.get(key) ?? null;
}

/** The heading row (one of the first 10) and which column is which field. */
export function findColumns(table: string[][]): { headerRow: number; columns: Map<ImportField, number> } | null {
  for (let r = 0; r < Math.min(table.length, 10); r++) {
    const columns = new Map<ImportField, number>();
    table[r].forEach((cell, c) => {
      const f = headerField(String(cell ?? ""));
      if (f && !columns.has(f)) columns.set(f, c);
    });
    if (columns.has("name") && columns.size >= 2) return { headerRow: r, columns };
  }
  return null;
}

export function parseBoard(text: string): Board | null {
  const t = text.toUpperCase().replace(/[^A-Z]/g, "");
  if (!t) return null;
  if (t.startsWith("CB") || t.includes("CBSE") || t.includes("CENTRAL")) return "CB";
  if (t.startsWith("MP") || t.includes("STATE") || t.includes("MADHYA") || t.includes("MPBSE")) return "MP";
  return null;
}

const ROMAN: Record<string, number> = { VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 };

export function parseClass(text: string): number | null {
  const t = text.toUpperCase().replace(/CLASS|STD|STANDARD|TH|ND|RD|ST|\./g, " ").trim();
  const n = /\b(6|7|8|9|10|11|12)\b/.exec(t);
  if (n) return Number(n[1]);
  const r = /\b(XII|XI|X|IX|VIII|VII|VI)\b/.exec(t);
  return r ? ROMAN[r[1]] : null;
}

/** "rahul SHARMA " → "Rahul Sharma" (a word already in mixed case, like "McKay", is kept). */
export function cleanName(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((w) => (w !== w.toLowerCase() && w !== w.toUpperCase() ? w : w.toLowerCase().replace(/(^|[.'-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase())))
    .join(" ");
}

/** One cell may hold two numbers ("98765 43210 / 91234 56789"). */
export function mobilesIn(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[\/,;|&]|\bor\b/i)) {
    const m = normalizeMobile(part);
    if (m && !out.includes(m)) out.push(m);
  }
  if (!out.length) {
    const m = normalizeMobile(text);
    if (m) out.push(m);
  }
  return out;
}

export function parseFee(text: string): number | null {
  const t = text.replace(/[₹,\s]|rs\.?|inr|\/-/gi, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 1_00_000 ? Math.round(n * 100) / 100 : null;
}

export function parseDueDay(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const iso = /^\d{4}-\d{2}-(\d{2})/.exec(t);
  const dmy = /^(\d{1,2})[\/.-]\d{1,2}[\/.-]\d{2,4}$/.exec(t);
  const n = Number(iso ? iso[1] : dmy ? dmy[1] : t.replace(/[^\d]/g, ""));
  return n >= 1 && n <= 28 ? n : null;
}

function parseLogin(text: string): GuardianRelation | null {
  const t = text.toLowerCase();
  if (/father|pita|papa|dad/.test(t)) return "father";
  if (/mother|mata|mummy|mom/.test(t)) return "mother";
  if (/guardian/.test(t)) return "guardian";
  if (/alternate|other/.test(t)) return "alternate";
  return null;
}

function norm(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** The batch a row belongs to: by the batch text, or the only batch of that class. */
export function matchBatch(text: string, board: Board, cls: number, batches: Pick<Batch, "id" | "board" | "class" | "name" | "start_time">[]): { id: string | null; choices: number } {
  const options = batches.filter((b) => b.board === board && b.class === cls);
  const t = norm(text);
  if (t) {
    const exact = options.filter((b) => [norm(b.name), norm(b.start_time ?? ""), norm(`${b.name}${b.start_time ?? ""}`)].includes(t));
    if (exact.length === 1) return { id: exact[0].id, choices: options.length };
    const near = options.filter((b) => {
      const n = norm(b.name);
      const time = norm(b.start_time ?? "");
      return (n && (t.includes(n) || n.includes(t))) || (time && (t.includes(time) || time.includes(t)));
    });
    if (near.length === 1) return { id: near[0].id, choices: options.length };
  }
  return { id: options.length === 1 ? options[0].id : null, choices: options.length };
}

export type ImportRow = {
  /** Line in the sheet (for "row 14 has…"). */
  line: number;
  name: string;
  board: Board | null;
  cls: number | null;
  batchText: string;
  batchId: string | null;
  /** How many batches that class has (to offer a choice when it could not be matched). */
  batchChoices: number;
  school: string | null;
  guardians: { relation: GuardianRelation; name: string | null; mobile: string }[];
  login: GuardianRelation | null;
  email: string | null;
  monthlyFee: number;
  dueDay: number;
  /** Dictionary keys of what stops this row. */
  errors: string[];
  /** Dictionary keys of what is fine but worth knowing. */
  warnings: string[];
  /** Same student twice in the file, or already in the app. */
  duplicateOf: string | null;
};

/** Turns the sheet into clean rows (no database checks yet). */
export function readImportRows(table: string[][], batches: Pick<Batch, "id" | "board" | "class" | "name" | "start_time">[]): { rows: ImportRow[]; missingHeader: boolean } {
  const found = findColumns(table);
  if (!found) return { rows: [], missingHeader: true };
  const { headerRow, columns } = found;
  const cell = (row: string[], f: ImportField) => {
    const c = columns.get(f);
    return c === undefined ? "" : String(row[c] ?? "").trim();
  };
  const rows: ImportRow[] = [];
  const seen = new Map<string, number>();
  for (let r = headerRow + 1; r < table.length; r++) {
    const raw = table[r];
    if (!raw || raw.every((v) => !String(v ?? "").trim())) continue;
    const errors: string[] = [];
    const warnings: string[] = [];
    const name = cleanName(cell(raw, "name"));
    if (name.length < 2) errors.push("students.import.err.name");
    const board = parseBoard(cell(raw, "board"));
    if (!board) errors.push("students.import.err.board");
    const cls = parseClass(cell(raw, "class"));
    if (!cls) errors.push("students.import.err.class");

    const guardians: ImportRow["guardians"] = [];
    const add = (relation: GuardianRelation, nameText: string | null, numbers: string[]) => {
      for (const m of numbers) {
        if (guardians.some((g) => g.mobile === m)) continue;
        if (!guardians.some((g) => g.relation === relation)) guardians.push({ relation, name: nameText, mobile: m });
        else if (!guardians.some((g) => g.relation === "alternate")) guardians.push({ relation: "alternate", name: null, mobile: m });
      }
    };
    const fName = cleanName(cell(raw, "father_name")) || null;
    const mName = cleanName(cell(raw, "mother_name")) || null;
    const gName = cleanName(cell(raw, "guardian_name")) || null;
    const badMobile = (f: ImportField) => cell(raw, f) && !mobilesIn(cell(raw, f)).length;
    add("father", fName, mobilesIn(cell(raw, "father_mobile")));
    add("mother", mName, mobilesIn(cell(raw, "mother_mobile")));
    add("guardian", gName, mobilesIn(cell(raw, "guardian_mobile")));
    add("alternate", null, mobilesIn(cell(raw, "alternate_mobile")));
    if ((["father_mobile", "mother_mobile", "guardian_mobile", "alternate_mobile"] as ImportField[]).some(badMobile)) warnings.push("students.import.warn.badMobile");
    if (!guardians.length) errors.push("students.import.err.mobile");
    const wanted = parseLogin(cell(raw, "login"));
    const login = guardians.find((g) => g.relation === wanted)?.relation ?? guardians[0]?.relation ?? null;

    const emailText = cell(raw, "email").toLowerCase();
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailText) ? emailText : null;
    if (emailText && !email) warnings.push("students.import.warn.badEmail");
    if (!email) warnings.push("students.import.warn.noEmail");

    const fee = parseFee(cell(raw, "monthly_fee"));
    if (cell(raw, "monthly_fee") && fee === null) warnings.push("students.import.warn.badFee");
    if (!fee) warnings.push("students.import.warn.noFee");
    const dueDay = parseDueDay(cell(raw, "due_day")) ?? 5;

    const batchText = cell(raw, "batch");
    let batchId: string | null = null;
    let batchChoices = 0;
    if (board && cls) {
      const m = matchBatch(batchText, board, cls, batches);
      batchId = m.id;
      batchChoices = m.choices;
      if (!m.choices) errors.push("students.import.err.noBatchForClass");
    }

    const key = `${name.toLowerCase()}|${board}|${cls}|${guardians[0]?.mobile ?? ""}`;
    const dupLine = seen.get(key);
    if (dupLine === undefined) seen.set(key, r + 1);

    rows.push({
      line: r + 1,
      name,
      board,
      cls,
      batchText,
      batchId,
      batchChoices,
      school: cleanName(cell(raw, "school")) || null,
      guardians,
      login,
      email,
      monthlyFee: fee ?? 0,
      dueDay,
      errors,
      warnings,
      duplicateOf: dupLine === undefined ? null : `line:${dupLine}`,
    });
  }
  return { rows, missingHeader: false };
}

/** Board, class, batch, then name: the order the list is shown and roll numbers are given. */
export function sortImportRows<T extends Pick<ImportRow, "board" | "cls" | "name"> & { batchLabel?: string }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      (a.board ?? "ZZ").localeCompare(b.board ?? "ZZ") ||
      (a.cls ?? 99) - (b.cls ?? 99) ||
      (a.batchLabel ?? "").localeCompare(b.batchLabel ?? "") ||
      a.name.localeCompare(b.name),
  );
}
