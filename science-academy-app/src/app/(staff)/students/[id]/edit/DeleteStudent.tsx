"use client";

import { useActionState, useState } from "react";
import { LoaderCircle, Trash2 } from "lucide-react";
import { useT } from "@/components/I18nProvider";
import { deleteStudent, type DeleteStudentState } from "../../actions";

/** Admin: delete a student for good (asks to type DELETE first). */
export function DeleteStudent({ studentId, name, bills }: { studentId: string; name: string; bills: number }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [state, action, pending] = useActionState<DeleteStudentState, FormData>(deleteStudent, null);
  return (
    <div className="mt-3 rounded-card border border-danger-line bg-card p-4">
      {!open ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted">{t("students.del.question")}</p>
          <button type="button" className="btn btn-danger shrink-0" onClick={() => setOpen(true)}>
            <Trash2 size={15} /> {t("students.del.button")}
          </button>
        </div>
      ) : (
        <form action={action} className="space-y-3">
          <input type="hidden" name="student_id" value={studentId} />
          <p className="text-sm font-semibold text-danger">{t("students.del.warning", { name })}</p>
          {bills > 0 && <p className="rounded-field bg-danger-soft px-3 py-2 text-sm font-bold text-danger">{t("students.del.billsToo", { n: bills })}</p>}
          <label className="block">
            <span className="label">{t("students.del.typeLabel")}</span>
            <input name="confirm" className="field" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" />
          </label>
          {state && !state.ok && <p className="text-sm font-semibold text-danger">{state.message}</p>}
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost flex-1" onClick={() => setOpen(false)} disabled={pending}>
              {t("core.cancel")}
            </button>
            <button className="btn flex-1 bg-danger text-white" disabled={pending || typed.trim() !== "DELETE"}>
              {pending ? <LoaderCircle size={15} className="animate-spin" /> : <Trash2 size={15} />} {t("students.del.confirm")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
