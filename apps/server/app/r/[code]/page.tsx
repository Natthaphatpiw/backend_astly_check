import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ReportView } from "@/components/report-view";
import { getBackend } from "@/lib/backend";
import { findPublicReport } from "@/lib/reports";

// Whoever has the link may read the report, so search engines must never list it.
export const metadata: Metadata = {
  title: "รายงานตรวจสภาพเครื่อง · Astly Check",
  robots: { index: false, follow: false },
};

// The report is read from the database on every visit and nothing is shown before it is there.
// Waiting for it, instead of streaming it into a placeholder, means a report arrives as complete
// HTML that needs no JavaScript. This switches off the check that the page has a static shell.
export const instant = false;

export default async function ReportPage(props: PageProps<"/r/[code]">) {
  const { code } = await props.params;
  const { lang } = await props.searchParams;

  const backend = getBackend();
  // A server without a database has no reports; say so the same way as for a wrong link.
  const data = backend ? await findPublicReport({ store: backend.store, now: () => new Date() }, code) : null;
  if (!data) notFound();

  return <ReportView data={data} lang={lang === "th" || lang === "en" ? lang : data.language} />;
}
