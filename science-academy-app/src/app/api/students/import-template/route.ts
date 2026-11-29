import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { can, staffForApi } from "@/lib/auth";
import { allBatches, batchShort } from "@/lib/batches";
import { boardName } from "@/lib/ids";

const HEADERS = [
  "Name",
  "Board",
  "Class",
  "Batch",
  "School",
  "Father Name",
  "Father Mobile",
  "Mother Name",
  "Mother Mobile",
  "Guardian Name",
  "Guardian Mobile",
  "Login",
  "Email",
  "Monthly Fee",
  "Fee Due Day",
];

/** The Excel to fill for a bulk import: Students (empty), an Example, the academy's Batches, and how to fill it. */
export async function GET() {
  const viewer = await staffForApi();
  if (!viewer || !can(viewer, "students.edit")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const batches = await allBatches();
  const wb = new ExcelJS.Workbook();
  wb.creator = "Science Academy";

  const head = (ws: ExcelJS.Worksheet) => {
    ws.addRow(HEADERS);
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B7BC2" } };
    ws.columns.forEach((c, i) => (c.width = [24, 10, 8, 18, 22, 20, 15, 20, 15, 20, 15, 10, 26, 12, 12][i] ?? 14));
    ws.views = [{ state: "frozen", ySplit: 1 }];
    // Mobile numbers as text so Excel does not turn them into 9.87E+09.
    for (const col of [7, 9, 11]) ws.getColumn(col).numFmt = "@";
  };

  const students = wb.addWorksheet("Students");
  head(students);

  const example = wb.addWorksheet("Example");
  head(example);
  const b9 = batches.find((b) => b.board === "CB") ?? batches[0];
  example.addRow(["Rahul Sharma", "CBSE", "9", b9 ? b9.name : "", "St. Joseph School", "Suresh Sharma", "9876543210", "Anita Sharma", "9123456789", "", "", "Father", "suresh@gmail.com", 1500, 5]);
  example.addRow(["Kavya Jain", "MP", "10th", "", "Govt. Girls School", "", "", "Ritu Jain", "98765 43211 / 91234 56780", "", "", "Mother", "", 1200, 10]);

  const list = wb.addWorksheet("Batches");
  list.addRow(["Board", "Class", "Batch (write this in the Batch column)", "Time"]);
  list.getRow(1).font = { bold: true };
  list.columns = [{ width: 12 }, { width: 8 }, { width: 36 }, { width: 14 }];
  for (const b of batches) list.addRow([boardName(b.board), b.class, b.name, b.start_time ?? ""]);
  if (!batches.length) list.addRow(["", "", "No batches yet: add them in Batches & faculty first", ""]);

  const how = wb.addWorksheet("How to fill");
  how.getColumn(1).width = 110;
  for (const line of [
    "STUDENTS SHEET BHARNE KA TARIKA",
    "",
    "• Har student ki ek line. Pehli line (headings) mat badlein. Columns aage-peeche ho jayein to bhi chalega.",
    "• Zaroori: Name, Board, Class, aur kam se kam ek mobile number.",
    "• Board: CBSE ya MP (MP Board, State bhi chalega). Class: 6 se 12 (9, 9th, IX, Class 9 sab chalega).",
    "• Batch: 'Batches' sheet se batch ka naam ya time likhein. Class ka ek hi batch ho to khali chhod sakte hain;",
    "  baaki app mein import ke waqt ek click mein chun sakte hain.",
    "• Mobile: 10 digit. Ek box mein do number ho to / se alag karein (doosra 'Alternate' ban jayega).",
    "• Login: Father / Mother / Guardian — jiske number se parent app mein login karega. Khali = pehla number.",
    "• Email: parent ka email (app login ka code isi par jata hai). Baad mein bhi bhar sakte hain.",
    "• Monthly Fee: sirf number (1500). Fee Due Day: mahine ki tareekh 1–28 (khali = 5).",
    "• Upload karne par app naam theek karti hai (rahul sharma → Rahul Sharma), board/class/batch se sort karti hai,",
    "  aur roll number usi kram mein deti hai. Jo student pehle se app mein hai ya file mein do baar hai, woh dobara nahi banta.",
    "",
    "'Example' sheet mein do sample lines hain. Data 'Students' sheet mein bharein.",
  ])
    how.addRow([line]);
  how.getRow(1).font = { bold: true, size: 13 };

  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(buf as ArrayBuffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="science-academy-students-import.xlsx"',
      "cache-control": "no-store",
    },
  });
}
