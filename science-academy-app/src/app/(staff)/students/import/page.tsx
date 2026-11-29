import { requirePermission } from "@/lib/auth";
import { Page, PageHeader } from "@/components/ui";
import { getT } from "@/lib/i18n/server";
import { ImportClient } from "./ImportClient";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("students.import.title") };
}

/** Many students at once from an Excel / CSV file. */
export default async function ImportPage() {
  const viewer = await requirePermission("students.edit");
  const { t } = await getT();
  return (
    <>
      <PageHeader title={t("students.import.title")} subtitle={t("students.import.subtitle")} back="/students" />
      <Page>
        <ImportClient defaultConsentBy={viewer.user.name} />
      </Page>
    </>
  );
}
