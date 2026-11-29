"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Copy, FileSpreadsheet, LoaderCircle, Upload, XCircle } from "lucide-react";
import { useT } from "@/components/I18nProvider";
import type { DictKey } from "@/lib/i18n";
import { importStudents, previewImport, type BatchChoice, type ImportInput, type ImportResult, type PreviewRow } from "./actions";

const BOARD: Record<string, string> = { CB: "CBSE", MP: "MP Board" };
const CHUNK = 20;

export function ImportClient({ defaultConsentBy }: { defaultConsentBy: string }) {
  const t = useT();
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [batches, setBatches] = useState<BatchChoice[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [consentBy, setConsentBy] = useState(defaultConsentBy);
  const [reading, startReading] = useTransition();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<ImportResult[] | null>(null);

  const batchOf = (r: PreviewRow) => r.batchId ?? chosen[`${r.board}|${r.cls}`] ?? null;
  const labelOf = (id: string | null) => batches.find((b) => b.id === id)?.label ?? "";

  const view = useMemo(() => {
    if (!rows) return null;
    const byLine = (a: PreviewRow, b: PreviewRow) => a.line - b.line;
    const bad = rows.filter((r) => r.errors.length).sort(byLine);
    const dup = rows.filter((r) => !r.errors.length && r.duplicateOf).sort(byLine);
    const rest = rows.filter((r) => !r.errors.length && !r.duplicateOf);
    const noBatch = rest.filter((r) => !batchOf(r));
    const ready = rest
      .filter((r) => batchOf(r))
      .map((r) => ({ ...r, batchLabel: labelOf(batchOf(r)) }))
      .sort((a, b) => (a.board ?? "").localeCompare(b.board ?? "") || (a.cls ?? 0) - (b.cls ?? 0) || a.batchLabel.localeCompare(b.batchLabel) || a.name.localeCompare(b.name));
    const groups: { key: string; title: string; rows: typeof ready }[] = [];
    for (const r of ready) {
      const key = `${r.board}|${r.cls}|${r.batchLabel}`;
      const g = groups.at(-1);
      if (g?.key === key) g.rows.push(r);
      else groups.push({ key, title: `${BOARD[r.board ?? ""] ?? ""} ${r.cls} · ${r.batchLabel}`, rows: [r] });
    }
    // Classes with more than one batch where the file did not say which.
    const ask = [...new Set(noBatch.map((r) => `${r.board}|${r.cls}`))].map((k) => {
      const [board, cls] = k.split("|");
      return { key: k, title: `${BOARD[board] ?? board} ${cls}`, n: noBatch.filter((r) => `${r.board}|${r.cls}` === k).length, options: batches.filter((b) => b.board === board && String(b.cls) === cls) };
    });
    return { bad, dup, ready, groups, ask, noBatch };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, chosen, batches]);

  function read(form: HTMLFormElement) {
    setError(null);
    setResults(null);
    setChosen({});
    startReading(async () => {
      const res = await previewImport(new FormData(form));
      if (!res.ok) {
        setRows(null);
        setError(res.message);
        return;
      }
      setRows(res.rows);
      setBatches(res.batches);
      setFileName(res.fileName);
    });
  }

  async function runImport() {
    if (!view || !view.ready.length) return;
    const list: ImportInput[] = view.ready.map((r) => ({
      line: r.line,
      name: r.name,
      board: r.board!,
      cls: r.cls!,
      batchId: batchOf(r)!,
      school: r.school,
      guardians: r.guardians,
      login: r.login!,
      email: r.email,
      monthlyFee: r.monthlyFee,
      dueDay: r.dueDay,
    }));
    const all: ImportResult[] = [];
    setProgress({ done: 0, total: list.length });
    for (let i = 0; i < list.length; i += CHUNK) {
      try {
        all.push(...(await importStudents(list.slice(i, i + CHUNK), consentBy)));
      } catch {
        all.push(...list.slice(i, i + CHUNK).map((r) => ({ line: r.line, ok: false, message: t("students.import.err.network") })));
      }
      setProgress({ done: Math.min(i + CHUNK, list.length), total: list.length });
    }
    setResults(all);
    setProgress(null);
  }

  if (results) {
    const ok = results.filter((r) => r.ok);
    const failed = results.filter((r) => !r.ok);
    const nameOf = new Map((rows ?? []).map((r) => [r.line, r.name]));
    return (
      <div className="space-y-3">
        <div className="rounded-card bg-ok-soft p-4 text-ok">
          <p className="flex items-center gap-2 text-lg font-extrabold">
            <CheckCircle2 size={20} /> {t("students.import.doneN", { n: ok.length })}
          </p>
          {ok.length > 0 && (
            <p className="mt-1 text-sm">
              {t("students.import.rollRange", { from: ok[0].code ?? "", to: ok.at(-1)?.code ?? "" })}
            </p>
          )}
        </div>
        {failed.length > 0 && (
          <div className="rounded-card bg-card p-4 shadow-card">
            <p className="mb-2 font-bold text-danger">{t("students.import.notDoneN", { n: failed.length })}</p>
            <ul className="space-y-1 text-sm">
              {failed.map((f) => (
                <li key={f.line}>
                  {t("students.import.line", { n: f.line })} · {nameOf.get(f.line)}: <span className="text-muted">{f.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Link href="/students" className="btn btn-primary">
            {t("students.import.openList")}
          </Link>
          <button type="button" className="btn btn-ghost" onClick={() => (setResults(null), setRows(null))}>
            {t("students.import.another")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="rounded-card bg-card p-4 shadow-card">
        <p className="mb-2 font-bold text-navy">{t("students.import.step1")}</p>
        <p className="mb-3 text-sm text-muted">{t("students.import.step1Help")}</p>
        <a href="/api/students/import-template" className="btn btn-soft">
          <FileSpreadsheet size={16} /> {t("students.import.template")}
        </a>
      </section>

      <section className="rounded-card bg-card p-4 shadow-card">
        <p className="mb-2 font-bold text-navy">{t("students.import.step2")}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            read(e.currentTarget);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input type="file" name="file" accept=".xlsx,.csv" required className="field max-w-sm py-2" />
          <button className="btn btn-primary" disabled={reading}>
            {reading ? <LoaderCircle size={16} className="animate-spin" /> : <Upload size={16} />} {t("students.import.check")}
          </button>
        </form>
        <p className="mt-2 text-xs text-muted">{t("students.import.formats")}</p>
        {error && <p className="mt-2 text-sm font-semibold text-danger">{error}</p>}
      </section>

      {view && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Count label={t("students.import.ready")} value={view.ready.length} tone="text-ok" />
            <Count label={t("students.import.needBatch")} value={view.noBatch.length} tone="text-warn" />
            <Count label={t("students.import.dupes")} value={view.dup.length} tone="text-muted" />
            <Count label={t("students.import.problems")} value={view.bad.length} tone="text-danger" />
          </div>
          <p className="text-xs text-muted">{t("students.import.fromFile", { file: fileName, n: rows?.length ?? 0 })}</p>

          {view.ask.length > 0 && (
            <section className="rounded-card border border-warn/40 bg-card p-4 shadow-card">
              <p className="mb-2 flex items-center gap-2 font-bold text-warn">
                <AlertTriangle size={17} /> {t("students.import.chooseBatches")}
              </p>
              <div className="space-y-2">
                {view.ask.map((a) => (
                  <label key={a.key} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-40 font-semibold">{t("students.import.classStudents", { cls: a.title, n: a.n })}</span>
                    <select className="field max-w-xs py-2" value={chosen[a.key] ?? ""} onChange={(e) => setChosen((c) => ({ ...c, [a.key]: e.target.value }))}>
                      <option value="">{t("students.import.pickBatch")}</option>
                      {a.options.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">{t("students.import.chooseHelp")}</p>
            </section>
          )}

          {view.groups.length > 0 && (
            <section className="space-y-3">
              <p className="font-bold text-navy">{t("students.import.willImport", { n: view.ready.length })}</p>
              {view.groups.map((g) => (
                <div key={g.key} className="overflow-hidden rounded-card bg-card shadow-card">
                  <div className="flex items-center justify-between border-b border-line bg-navy-soft px-4 py-2">
                    <span className="text-[13px] font-bold text-navy">{g.title}</span>
                    <span className="text-xs font-semibold text-muted">{g.rows.length}</span>
                  </div>
                  <ul className="divide-y divide-line">
                    {g.rows.map((r) => (
                      <li key={r.line} className="px-4 py-2 text-[13.5px]">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="font-semibold">{r.name}</span>
                          <span className="text-muted">{r.shownMobiles.join(", ")}</span>
                          <span className="text-muted">{r.monthlyFee ? `₹${r.monthlyFee} · ${t("students.import.dueOn", { n: r.dueDay })}` : ""}</span>
                        </div>
                        {r.warnings.length > 0 && <p className="text-[12px] text-warn">{r.warnings.map((w) => t(w as DictKey)).join(" · ")}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}

          {view.dup.length > 0 && (
            <Details icon={<Copy size={15} />} title={t("students.import.dupTitle", { n: view.dup.length })}>
              {view.dup.map((r) => (
                <li key={r.line}>
                  {t("students.import.line", { n: r.line })} · {r.name} —{" "}
                  {r.duplicateOf?.startsWith("app:") ? t("students.import.inApp", { code: r.duplicateOf.slice(4) }) : t("students.import.sameAs", { n: (r.duplicateOf ?? "").slice(5) })}
                </li>
              ))}
            </Details>
          )}
          {view.bad.length > 0 && (
            <Details icon={<XCircle size={15} />} title={t("students.import.badTitle", { n: view.bad.length })} danger>
              {view.bad.map((r) => (
                <li key={r.line}>
                  {t("students.import.line", { n: r.line })} · {r.name || "—"}: {r.errors.map((e) => t(e as DictKey)).join(" · ")}
                </li>
              ))}
            </Details>
          )}

          {view.ready.length > 0 && (
            <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[var(--color-primary)]" />
                <span>{t("students.import.consent")}</span>
              </label>
              <label className="block max-w-sm">
                <span className="label">{t("students.import.consentBy")}</span>
                <input className="field" value={consentBy} onChange={(e) => setConsentBy(e.target.value)} />
              </label>
              {progress ? (
                <div>
                  <div className="h-2 overflow-hidden rounded-full bg-line">
                    <div className="h-full bg-primary transition-all" style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-muted">{t("students.import.progress", { done: progress.done, total: progress.total })}</p>
                </div>
              ) : (
                <button type="button" className="btn btn-green w-full py-3 sm:w-auto" disabled={!consent || !consentBy.trim()} onClick={() => void runImport()}>
                  <CheckCircle2 size={18} /> {t("students.import.go", { n: view.ready.length })}
                </button>
              )}
              <p className="text-xs text-muted">{t("students.import.goHelp")}</p>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-field bg-card px-3 py-2 text-center shadow-card">
      <p className={`text-xl font-extrabold ${tone}`}>{value}</p>
      <p className="text-[11px] font-semibold text-muted">{label}</p>
    </div>
  );
}

function Details({ icon, title, danger, children }: { icon: React.ReactNode; title: string; danger?: boolean; children: React.ReactNode }) {
  return (
    <details className="rounded-card bg-card p-4 shadow-card">
      <summary className={`flex cursor-pointer items-center gap-2 font-bold ${danger ? "text-danger" : "text-muted"}`}>
        {icon} {title}
      </summary>
      <ul className="mt-2 space-y-1 text-sm">{children}</ul>
    </details>
  );
}
