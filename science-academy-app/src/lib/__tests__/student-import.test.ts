import { describe, expect, it } from "vitest";
import { cleanName, findColumns, matchBatch, mobilesIn, parseBoard, parseClass, parseDueDay, parseFee, readImportRows, sortImportRows } from "../student-import";

const batches = [
  { id: "b1", board: "CB" as const, class: 9, name: "Foundation", start_time: "4:00 PM" },
  { id: "b2", board: "CB" as const, class: 9, name: "PCB", start_time: "7:00 AM" },
  { id: "b3", board: "MP" as const, class: 10, name: "PCM", start_time: "9:30 AM" },
];

describe("student import", () => {
  it("reads boards and classes written in many ways", () => {
    expect(parseBoard("C.B.S.E.")).toBe("CB");
    expect(parseBoard("MP Board")).toBe("MP");
    expect(parseBoard("State")).toBe("MP");
    expect(parseBoard("ICSE")).toBe(null);
    expect(parseClass("9th")).toBe(9);
    expect(parseClass("Class X")).toBe(10);
    expect(parseClass("XII")).toBe(12);
    expect(parseClass("std 7")).toBe(7);
    expect(parseClass("5")).toBe(null);
  });
  it("cleans names, numbers, fees and due days", () => {
    expect(cleanName("  rahul   SHARMA ")).toBe("Rahul Sharma");
    expect(cleanName("RAHUL SHARMA")).toBe("Rahul Sharma");
    expect(cleanName("McKay Rao")).toBe("McKay Rao");
    expect(mobilesIn("98765 43210 / +91 91234-56789")).toEqual(["9876543210", "9123456789"]);
    expect(mobilesIn("12345")).toEqual([]);
    expect(parseFee("₹1,500/-")).toBe(1500);
    expect(parseFee("Rs. 800")).toBe(800);
    expect(parseDueDay("10")).toBe(10);
    expect(parseDueDay("2026-11-07")).toBe(7);
    expect(parseDueDay("31")).toBe(null);
  });
  it("finds the heading row and columns in any order", () => {
    const f = findColumns([["Student list 2026"], ["Std", "Naam", "Mobile No."], ["9", "A", "9876543210"]]);
    expect(f?.headerRow).toBe(1);
    expect(f?.columns.get("name")).toBe(1);
    expect(f?.columns.get("class")).toBe(0);
    expect(f?.columns.get("father_mobile")).toBe(2);
  });
  it("picks the batch by name or time, or the only batch of the class", () => {
    expect(matchBatch("pcb", "CB", 9, batches).id).toBe("b2");
    expect(matchBatch("4 pm", "CB", 9, batches).id).toBe(null);
    expect(matchBatch("4:00 PM", "CB", 9, batches).id).toBe("b1");
    expect(matchBatch("", "CB", 9, batches)).toEqual({ id: null, choices: 2 });
    expect(matchBatch("", "MP", 10, batches).id).toBe("b3");
    expect(matchBatch("", "MP", 6, batches)).toEqual({ id: null, choices: 0 });
  });
  it("turns a sheet into clean rows, flags problems and repeats, and sorts", () => {
    const { rows } = readImportRows(
      [
        ["Name", "Board", "Class", "Father Name", "Father Mobile", "Mother Mobile", "Fees", "Batch"],
        ["zoya khan", "MP", "10", "irfan khan", "9876543210", "", "1200", ""],
        ["Aman", "CBSE", "9th", "", "98765 43211 / 9123456789", "9123456789", "", "pcb"],
        ["", "CBSE", "9", "", "9000000000", "", "", ""],
        ["ZOYA KHAN", "mp", "X", "", "9876543210", "", "", ""],
      ],
      batches,
    );
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ name: "Zoya Khan", board: "MP", cls: 10, batchId: "b3", monthlyFee: 1200, login: "father" });
    expect(rows[1].guardians.map((g) => g.relation)).toEqual(["father", "alternate"]);
    expect(rows[1].batchId).toBe("b2");
    expect(rows[1].warnings).toContain("students.import.warn.noFee");
    expect(rows[2].errors).toContain("students.import.err.name");
    expect(rows[3].duplicateOf).toBe("line:2");
    const sorted = sortImportRows(rows.filter((r) => !r.errors.length));
    expect(sorted.map((r) => r.name)).toEqual(["Aman", "Zoya Khan", "Zoya Khan"]);
  });
});
