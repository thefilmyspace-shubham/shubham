import "server-only";
import { adminClient } from "./supabase/admin";
import { addDays, clockLabel, dateLabel, todayIst } from "./format";
import { studentsForTest } from "./academics";
import { notify, parentUserOf, type NewNotification } from "./notify";
import { all } from "./i18n";
import { queueWhatsApp, waText, type WaItem } from "./wa";
import type { Test } from "./types";

/**
 * Once a day: every test tomorrow → each student's parent gets a reminder
 * (app + WhatsApp). One per test and student, however often it runs.
 */
export async function runExamReminders(now: Date = new Date()): Promise<Record<string, number>> {
  const tomorrow = addDays(todayIst(now), 1);
  const { data } = await adminClient().from("tests").select("*").eq("date", tomorrow);
  const tests = ((data ?? []) as Test[]).filter((x) => !x.done_at);
  const items: NewNotification[] = [];
  const wa: WaItem[] = [];
  for (const test of tests) {
    const what = `${test.name}${test.subject && !test.name.toLowerCase().includes(test.subject.toLowerCase()) ? ` (${test.subject})` : ""}`;
    const time = test.start_time ? `, ${clockLabel(test.start_time)}` : "";
    for (const s of await studentsForTest(test, null)) {
      const parent = await parentUserOf(s.id);
      if (!parent) continue;
      const key = `exam-${test.id}-${s.id}`;
      items.push({
        userId: parent.id,
        kind: "exam_reminder",
        title: all("core.exam.notifTitle", { test: what }),
        body: all("core.exam.notifBody", { name: s.name, date: dateLabel(test.date), time }),
        link: "/parent/timetable",
        dedupeKey: key,
      });
      wa.push({
        kind: "exam",
        mobile: parent.mobile,
        text: waText(parent.language, "core.wa.exam", { name: s.name, test: what, date: dateLabel(test.date), time }),
        dedupeKey: key,
        studentId: s.id,
      });
    }
  }
  await notify(items);
  const queued = await queueWhatsApp(wa);
  return { tests: tests.length, parents: items.length, whatsapp_queued: queued };
}
