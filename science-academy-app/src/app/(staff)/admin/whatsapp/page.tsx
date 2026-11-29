import QRCode from "qrcode";
import { AlertTriangle, CheckCircle2, Download, Info, KeyRound, Send, Smartphone, WifiOff } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { dateTimeLabel, todayIst } from "@/lib/format";
import { maskMobile } from "@/lib/ids";
import { WA_KINDS, gatewayState, waKinds, type WaKind } from "@/lib/wa";
import { Banner, Card, Chip, Empty, Page, PageHeader, Section, Stat } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { getT } from "@/lib/i18n/server";
import type { DictKey } from "@/lib/i18n";
import { resetWaKey, retryWaFailed, saveWaKinds, sendWaTest } from "./actions";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("admin.wa.title") };
}

const KIND_LABEL: Record<WaKind | "test", DictKey> = {
  absent: "admin.wa.kind.absent",
  late: "admin.wa.kind.late",
  exam: "admin.wa.kind.exam",
  notice: "admin.wa.kind.notice",
  fees: "admin.wa.kind.fees",
  result: "admin.wa.kind.result",
  test: "admin.wa.kind.test",
};

type Row = { id: string; kind: string; to_mobile: string; status: string; error: string | null; created_at: string; sent_at: string | null };

/** Admin: WhatsApp from the academy's own number (gateway status, QR, what is sent, recent messages). */
export default async function WhatsAppPage({ searchParams }: { searchParams: Promise<{ saved?: string; test?: string; error?: string; newkey?: string }> }) {
  await requirePermission("admin.access");
  const { t } = await getT();
  const sp = await searchParams;
  const db = adminClient();
  const dayStart = `${todayIst()}T00:00:00+05:30`;
  const [gw, kinds, recent, queued, sentToday, failedToday] = await Promise.all([
    gatewayState(),
    waKinds(),
    db.from("whatsapp_messages").select("id, kind, to_mobile, status, error, created_at, sent_at").order("created_at", { ascending: false }).limit(30),
    db.from("whatsapp_messages").select("id", { count: "exact", head: true }).in("status", ["queued", "sending"]),
    db.from("whatsapp_messages").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", dayStart),
    db.from("whatsapp_messages").select("id", { count: "exact", head: true }).eq("status", "failed").gte("created_at", dayStart),
  ]);
  const setUp = !recent.error;
  const rows = (recent.data ?? []) as Row[];
  const running = gw.running;
  const qrImage = running && gw.state === "qr" && gw.qr ? await QRCode.toDataURL(gw.qr, { margin: 1, width: 260 }) : null;

  return (
    <>
      <PageHeader title={t("admin.wa.title")} subtitle={t("admin.wa.subtitle")} back="/more" />
      <Page>
        {!setUp && (
          <div className="mb-3">
            <Banner tone="danger" icon={AlertTriangle}>
              {t("admin.wa.needsSql")}
            </Banner>
          </div>
        )}
        {sp.saved && <Banner tone="ok">{t("admin.wa.saved")}</Banner>}
        {sp.test && <Banner tone="ok">{t("admin.wa.testQueued")}</Banner>}
        {sp.newkey && <Banner tone="warn">{t("admin.wa.newKeyDone")}</Banner>}
        {sp.error === "mobile" && <Banner tone="danger">{t("admin.wa.badMobile")}</Banner>}

        <Section title={t("admin.wa.status")}>
          <Card className="p-4">
            {running && gw.state === "connected" ? (
              <p className="flex items-center gap-2 font-bold text-ok">
                <CheckCircle2 size={18} /> {t("admin.wa.connected", { number: gw.number ? `+${gw.number}` : "" })}
              </p>
            ) : running && gw.state === "qr" ? (
              <div className="space-y-3">
                <p className="flex items-center gap-2 font-bold text-warn">
                  <Smartphone size={18} /> {t("admin.wa.scanQr")}
                </p>
                {qrImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qrImage} alt="WhatsApp QR" width={260} height={260} className="rounded-field border border-line" />
                )}
                <p className="text-xs text-muted">{t("admin.wa.qrHelp")}</p>
              </div>
            ) : running ? (
              <p className="flex items-center gap-2 font-bold text-muted">
                <Smartphone size={18} /> {t("admin.wa.starting")}
              </p>
            ) : (
              <div className="space-y-1">
                <p className="flex items-center gap-2 font-bold text-danger">
                  <WifiOff size={18} /> {gw.seenAt ? t("admin.wa.offline", { when: dateTimeLabel(gw.seenAt) }) : t("admin.wa.never")}
                </p>
                <p className="text-xs text-muted">{t("admin.wa.offlineHelp")}</p>
              </div>
            )}
          </Card>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <Stat label={t("admin.wa.waiting")} value={queued.count ?? 0} />
            <Stat label={t("admin.wa.sentToday")} value={sentToday.count ?? 0} tone="ok" />
            <Stat label={t("admin.wa.failedToday")} value={failedToday.count ?? 0} tone={failedToday.count ? "danger" : "ok"} />
          </div>
        </Section>

        <Section title={t("admin.wa.setupTitle")}>
          <Card className="space-y-3 p-4 text-sm">
            <Banner tone="warn" icon={AlertTriangle}>
              {t("admin.wa.risk")}
            </Banner>
            <ol className="list-decimal space-y-1 pl-5 text-fg">
              <li>{t("admin.wa.step1")}</li>
              <li>{t("admin.wa.step2")}</li>
              <li>{t("admin.wa.step3")}</li>
              <li>{t("admin.wa.step4")}</li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <a href="/api/wa/download" className="btn btn-primary">
                <Download size={16} /> {t("admin.wa.download")}
              </a>
              <form action={resetWaKey}>
                <SubmitButton className="btn btn-ghost">
                  <KeyRound size={16} /> {t("admin.wa.newKey")}
                </SubmitButton>
              </form>
            </div>
            <p className="flex items-start gap-1.5 text-xs text-muted">
              <Info size={14} className="mt-px shrink-0" /> {t("admin.wa.keyNote")}
            </p>
          </Card>
        </Section>

        <Section title={t("admin.wa.whatTitle")}>
          <Card className="p-4">
            <form action={saveWaKinds} className="space-y-2">
              {WA_KINDS.map((k) => (
                <label key={k} className="flex cursor-pointer items-center gap-3 rounded-field px-2 py-1.5 hover:bg-field">
                  <input type="checkbox" name={k} defaultChecked={kinds[k]} className="h-5 w-5 accent-[var(--color-primary)]" />
                  <span className="text-[14.5px] font-semibold">{t(KIND_LABEL[k])}</span>
                </label>
              ))}
              <SubmitButton className="btn btn-primary mt-2">{t("core.save")}</SubmitButton>
            </form>
          </Card>
        </Section>

        <Section title={t("admin.wa.testTitle")}>
          <Card className="p-4">
            <form action={sendWaTest} className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1">
                <span className="label">{t("admin.wa.testMobile")}</span>
                <input name="mobile" inputMode="numeric" className="field" placeholder="98XXXXXXXX" />
              </label>
              <SubmitButton className="btn btn-soft">
                <Send size={15} /> {t("admin.wa.sendTest")}
              </SubmitButton>
            </form>
          </Card>
        </Section>

        <Section
          title={t("admin.wa.recent")}
          action={
            failedToday.count ? (
              <form action={retryWaFailed}>
                <SubmitButton className="text-[13px] font-bold text-primary">{t("admin.wa.retry")}</SubmitButton>
              </form>
            ) : undefined
          }
        >
          {rows.length === 0 ? (
            <Empty>{t("admin.wa.none")}</Empty>
          ) : (
            <Card className="divide-y divide-line overflow-hidden">
              {rows.map((r) => (
                <div key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold">
                      {t(KIND_LABEL[(r.kind in KIND_LABEL ? r.kind : "notice") as WaKind])} · {maskMobile(r.to_mobile)}
                    </p>
                    <p className="truncate text-[12px] text-muted">
                      {dateTimeLabel(r.sent_at ?? r.created_at)}
                      {r.error ? ` · ${r.error}` : ""}
                    </p>
                  </div>
                  <Chip tone={r.status === "sent" ? "ok" : r.status === "failed" ? "danger" : r.status === "queued" || r.status === "sending" ? "primary" : "neutral"}>
                    {t(`admin.wa.st.${(["queued", "sending", "sent", "failed", "skipped", "cancelled"].includes(r.status) ? r.status : "skipped") as "queued"}`)}
                  </Chip>
                </div>
              ))}
            </Card>
          )}
        </Section>
      </Page>
    </>
  );
}
