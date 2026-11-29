import { SubmitButton } from "@/components/SubmitButton";
import { notFound } from "next/navigation";
import { can, requirePermission } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { sessionYearFor } from "@/lib/ids";
import { getStudent, nextRollPreview } from "@/lib/students";
import { getT } from "@/lib/i18n/server";
import { Banner, Page, PageHeader } from "@/components/ui";
import { StudentForm } from "../../StudentForm";
import { batchOptions, formInitial } from "../../form-data";
import { markActive, markLeft } from "../../actions";
import { DeleteStudent } from "./DeleteStudent";

export const metadata = { title: "Edit student" };

async function billCount(studentId: string): Promise<number> {
  const { count } = await adminClient().from("invoices").select("id", { count: "exact", head: true }).eq("student_id", studentId);
  return count ?? 0;
}

export default async function EditStudentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ draft?: string }>;
}) {
  const viewer = await requirePermission("students.edit");
  const { t } = await getT();
  const { id } = await params;
  const { draft } = await searchParams;
  const student = await getStudent(id);
  if (!student) notFound();
  const [batches, nextRoll, initial] = await Promise.all([batchOptions(), nextRollPreview(), formInitial(student, !can(viewer, "students.contacts"))]);
  const isDraft = student.status === "draft";
  return (
    <>
      <PageHeader
        title={isDraft ? t("students.edit.finish") : t("students.edit.title", { name: student.name })}
        subtitle={isDraft ? t("students.edit.draftSub") : student.code}
        back={isDraft ? "/students?status=draft" : `/students/${student.id}`}
      />
      <Page wide>
        {draft && (
          <div className="mb-3">
            <Banner tone="ok">{t("students.edit.draftSaved")}</Banner>
          </div>
        )}
        <StudentForm
          batches={batches}
          nextRoll={nextRoll}
          defaultSession={sessionYearFor(new Date())}
          consentText={t("students.consent.text")}
          initial={initial}
        />
        {student.status === "active" && (
          <form action={markLeft} className="mt-6 flex items-center justify-between gap-3 rounded-card border border-danger-line bg-card p-4">
            <input type="hidden" name="student_id" value={student.id} />
            <p className="text-sm text-muted">{t("students.edit.leftQ")}</p>
            <SubmitButton className="btn btn-danger shrink-0">{t("students.edit.markLeft")}</SubmitButton>
          </form>
        )}
        {student.status === "left" && (
          <form action={markActive} className="mt-6 flex items-center justify-between gap-3 rounded-card bg-card p-4 shadow-card">
            <input type="hidden" name="student_id" value={student.id} />
            <p className="text-sm text-muted">{t("students.edit.isLeft")}</p>
            <SubmitButton className="btn btn-soft shrink-0">{t("students.edit.markActive")}</SubmitButton>
          </form>
        )}
        {viewer.user.role === "admin" && <DeleteStudent studentId={student.id} name={student.name} bills={await billCount(student.id)} />}
      </Page>
    </>
  );
}
