import {
  GRADE_TEXT,
  GROUP_TEXT,
  LOCK_SUMMARY_DETAIL,
  LOCK_SUMMARY_TEXT,
  REFERENCE_ONLY_TEXT,
  SOURCE_TEXT,
  STATUS_TEXT,
  attentionItems,
  displayStatus,
  formatMetric,
  reasonText,
  resultTitle,
  resultsByGroup,
  statusLabel,
  summarize,
  testHow,
  type DisplayStatus,
  type Language,
  type LockSummary,
  type TestResult,
} from "@astly/shared";
import type { ReactNode } from "react";

import { formatBangkokDate, formatBangkokDateTime } from "../lib/format";
import type { PublicReport } from "../lib/reports";
import type { ImeiHistory } from "../lib/store";
import { BrandBar } from "./brand";

/**
 * The public report. Plain server-rendered HTML: expanding a result is a <details> element and
 * the language switch is a link, so the page needs no JavaScript. The layout follows the PDF
 * (packages/shared/src/report-html.ts) and the wording comes from the same shared texts.
 */

type Text = { th: string; en: string };

// Wording that only this page has. Everything about a result comes from @astly/shared.
const TEXT = {
  subtitle: { th: "รายงานตรวจสภาพเครื่อง", en: "Device inspection report" },
  inspected: { th: "วันที่ตรวจ", en: "Inspected" },
  reportCode: { th: "รหัสรายงาน", en: "Report code" },
  // {date} is filled in; the Thai date already ends with "น.", so only English adds a full stop.
  uploaded: { th: "รายงานนี้ส่งจากแอพ Astly Check เมื่อ {date}", en: "Uploaded from the Astly Check app on {date}." },
  serverCopy: {
    th: "หน้านี้คือฉบับที่ server เก็บไว้ ใช้เทียบกับไฟล์ PDF หรือภาพที่ได้รับมา",
    en: "This page is the copy kept on the server. Compare it with any PDF or picture you were given.",
  },
  unverified: {
    th: "ยังไม่ได้ยืนยันด้วย device attestation: server ยังตรวจไม่ได้ว่ารายงานมาจากแอพแท้บนเครื่องจริง ค่าที่วัดได้จึงยังปลอมได้",
    en: "Not yet confirmed by device attestation: the server cannot yet verify that this report came from the genuine app on a real device, so the measured values could be forged.",
  },
  attested: {
    th: "บันทึกโดยแอพแท้บนเครื่องแท้ และไม่ถูกแก้ไขหลังบันทึก",
    en: "Recorded by the genuine app on a genuine device, and not changed since.",
  },
  emulator: { th: "ตรวจบนเครื่องจำลอง ไม่ใช่ฮาร์ดแวร์จริง", en: "Run on an emulator, not real hardware." },
  expires: { th: "ลิงก์นี้เปิดได้ถึง {date}", en: "This link works until {date}." },
  condition: { th: "สภาพเครื่อง", en: "Condition" },
  noGrade: { th: "ตรวจไม่ครบพอจะให้เกรด", en: "Too few items tested to grade" },
  coverage: { th: "ตรวจได้", en: "Coverage" },
  untested: { th: "ไม่ได้ตรวจหรือสรุปไม่ได้", en: "Untested or inconclusive" },
  locks: { th: "ล็อกและกรรมสิทธิ์", en: "Locks and ownership" },
  attention: { th: "รายการที่ควรดูก่อน", en: "Look at these first" },
  details: { th: "วิธีตรวจและค่าที่วัดได้", en: "How it was tested and measured values" },
  how: { th: "วิธีตรวจ", en: "How it was tested" },
  values: { th: "ค่าที่วัดได้", en: "Measured values" },
  source: { th: "ที่มาของผล", en: "Source" },
  confidence: { th: "ความมั่นใจ", en: "Confidence" },
  ruleset: { th: "เกณฑ์ตัดสิน", en: "Ruleset" },
  disclaimer: {
    th: "ผลตรวจเบื้องต้นจากแอพ ไม่ใช่การรับรองจากผู้ผลิต รายงานนี้ไม่ได้ตรวจภาระหนี้และไม่ได้รับรองกรรมสิทธิ์ของเครื่อง",
    en: "Results come from the app; they are not a manufacturer certification. This report does not check debts and does not certify ownership.",
  },
} satisfies Record<string, Text>;

const CONFIDENCE_TEXT: Record<TestResult["confidence"], Text> = {
  high: { th: "สูง", en: "High" },
  medium: { th: "ปานกลาง", en: "Medium" },
  low: { th: "ต่ำ", en: "Low" },
};

// Colour never stands alone: every chip also carries the status word.
const TONE: Record<DisplayStatus, string> = {
  PASS: "bg-green-soft text-green-strong",
  WARNING: "bg-warning-soft text-warning",
  FAIL: "bg-fail-soft text-fail",
  NOT_TESTED: "bg-surface text-muted",
  NOT_SUPPORTED: "bg-surface text-muted",
  INCONCLUSIVE: "bg-surface text-muted",
  REFERENCE_ONLY: "bg-surface text-muted",
  NO_SIGNAL: "bg-surface text-muted",
};

// Only "ready" is green: the inspector's word without an IMEI check is still an unfinished check.
const LOCK_TONE: Record<LockSummary, string> = {
  ready: "text-green-strong",
  partial: "text-muted",
  not_ready: "text-warning",
  incomplete: "text-muted",
};

function Chip({ result, lang }: { result: TestResult; lang: Language }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${TONE[displayStatus(result)]}`}>
      {statusLabel(result, lang)}
    </span>
  );
}

function reasonsOf(result: TestResult, lang: Language): string {
  return result.reasons.map((code) => reasonText(code, lang)).join(" ");
}

function ResultRow({ result, lang }: { result: TestResult; lang: Language }) {
  const reasons = reasonsOf(result, lang);
  const how = testHow(result.testId, lang);
  // A model without the part has nothing measured worth showing.
  const metrics =
    result.status === "NOT_SUPPORTED"
      ? []
      : Object.entries(result.metrics)
          .filter(([, value]) => value != null && value !== "")
          .map(([key, value]) => ({ key, ...formatMetric(key, value, lang) }));

  return (
    <li className="grid grid-cols-1 gap-1 border-b border-surface py-3 sm:grid-cols-[8.5rem_1fr] sm:gap-3">
      <div>
        <Chip result={result} lang={lang} />
      </div>
      <div className="min-w-0">
        <div className="font-semibold">{resultTitle(result, lang)}</div>
        {reasons ? <p className="text-sm text-gray-700">{reasons}</p> : null}
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer text-muted">{TEXT.details[lang]}</summary>
          <dl className="mt-2 space-y-2 rounded-md bg-surface p-3">
            {how ? (
              <div>
                <dt className="text-xs font-bold text-muted">{TEXT.how[lang]}</dt>
                <dd>{how}</dd>
              </div>
            ) : null}
            {metrics.length > 0 ? (
              <div>
                <dt className="text-xs font-bold text-muted">{TEXT.values[lang]}</dt>
                <dd>
                  <ul>
                    {metrics.map((metric) => (
                      <li key={metric.key} className="flex justify-between gap-3">
                        <span>{metric.label}</span>
                        <span className="break-all text-right font-mono text-[13px]">{metric.value}</span>
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-3">
              <dt className="text-xs font-bold text-muted">{TEXT.source[lang]}</dt>
              <dd>{SOURCE_TEXT[result.source][lang]}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-xs font-bold text-muted">{TEXT.confidence[lang]}</dt>
              <dd>{CONFIDENCE_TEXT[result.confidence][lang]}</dd>
            </div>
          </dl>
        </details>
      </div>
    </li>
  );
}

/** One line saying this device has been reported before. The match is by IMEI hash only. */
function historyLine(history: ImeiHistory, lang: Language): string {
  const count = history.earlierReports;
  const latest = history.lastAt ? formatBangkokDateTime(history.lastAt, lang) : null;
  if (lang === "th") {
    return `เครื่องนี้ (เทียบจาก IMEI) มีรายงานก่อนหน้านี้ในระบบ ${count} ฉบับ${latest ? ` ล่าสุดเมื่อ ${latest}` : ""}`;
  }
  return `This device (matched by IMEI) has ${count} earlier ${count === 1 ? "report" : "reports"} on this system${latest ? `; the latest was on ${latest}` : ""}.`;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export function ReportView({ data, lang }: { data: PublicReport; lang: Language }) {
  const { report } = data;
  const device = report.device;
  const summary = summarize(report.results);
  const attention = attentionItems(report.results);
  const title = device.marketName ?? [device.brand, device.model].filter(Boolean).join(" ");
  const coveragePercent = Math.round(summary.coverage * 100);
  const other: Language = lang === "th" ? "en" : "th";
  const t = (text: Text) => text[lang];

  return (
    <main lang={lang} className="mx-auto max-w-2xl px-4 pb-12 pt-4 text-[15px] leading-relaxed">
      <BrandBar
        subtitle={t(TEXT.subtitle)}
        action={
          // A plain link: the page is rendered on the server for each language.
          <a href={`?lang=${other}`} lang={other} className="rounded border border-line px-2 py-0.5 text-ink">
            {other === "en" ? "English" : "ไทย"}
          </a>
        }
      />

      <header className="mt-5">
        <h1 className="text-2xl font-bold leading-tight">{title}</h1>
        <p className="text-muted">
          {device.model} · {device.osName} {device.osVersion}
        </p>
        <dl className="mt-3 space-y-0.5 text-sm">
          <Fact label={t(TEXT.inspected)}>
            <span className="font-semibold">{formatBangkokDateTime(report.finishedAt ?? report.createdAt, lang)}</span>
          </Fact>
          <Fact label={t(TEXT.reportCode)}>
            <span className="font-mono">{data.code}</span>
          </Fact>
          {report.referenceId ? <Fact label="Reference ID">{report.referenceId}</Fact> : null}
          {data.imeiLast4 ? (
            <Fact label="IMEI">
              <span className="font-mono">{`${"•".repeat(11)}${data.imeiLast4}`}</span>
            </Fact>
          ) : null}
        </dl>
      </header>

      <section className="mt-4 space-y-1 rounded-lg border border-line bg-surface p-3 text-sm">
        <p>
          {t(TEXT.uploaded).replace("{date}", formatBangkokDateTime(data.uploadedAt, lang))} {t(TEXT.serverCopy)}
        </p>
        <p className={data.trustTier === "attested" ? "font-semibold text-green-strong" : "font-semibold text-warning"}>
          {t(data.trustTier === "attested" ? TEXT.attested : TEXT.unverified)}
        </p>
        {device.isEmulator ? <p className="font-semibold text-fail">{t(TEXT.emulator)}</p> : null}
        {data.expiresAt ? <p className="text-muted">{t(TEXT.expires).replace("{date}", formatBangkokDate(data.expiresAt, lang))}</p> : null}
      </section>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <section className="rounded-lg border border-line p-4">
          <h2 className="text-xs font-bold text-muted">{t(TEXT.condition)}</h2>
          <div className="mt-2 flex items-center gap-3">
            <div
              className={`flex size-14 shrink-0 items-center justify-center rounded-full text-3xl font-bold text-white ${summary.grade ? "bg-brand" : "bg-muted"}`}
            >
              {summary.grade ?? "-"}
            </div>
            <div>
              <div className="font-bold">{summary.grade ? GRADE_TEXT[summary.grade][lang] : t(TEXT.noGrade)}</div>
              <div className="text-sm">
                <span className="text-green-strong">
                  {STATUS_TEXT.PASS[lang]} {summary.passed}
                </span>
                {" · "}
                <span className="text-warning">
                  {STATUS_TEXT.WARNING[lang]} {summary.warnings}
                </span>
                {" · "}
                <span className="text-fail">
                  {STATUS_TEXT.FAIL[lang]} {summary.failed}
                </span>
              </div>
            </div>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded bg-line" aria-hidden="true">
            <div className="h-full bg-green" style={{ width: `${coveragePercent}%` }} />
          </div>
          <p className="mt-1 text-sm text-muted">
            {t(TEXT.coverage)} {coveragePercent}% · {t(TEXT.untested)} {summary.untested} · {REFERENCE_ONLY_TEXT[lang]}{" "}
            {summary.referenceOnly}
          </p>
        </section>

        <section className="rounded-lg border border-line p-4">
          <h2 className="text-xs font-bold text-muted">{t(TEXT.locks)}</h2>
          <div className={`mt-2 font-bold ${LOCK_TONE[summary.locks]}`}>{LOCK_SUMMARY_TEXT[summary.locks][lang]}</div>
          <p className="mt-1 text-sm">{LOCK_SUMMARY_DETAIL[summary.locks][lang]}</p>
        </section>
      </div>

      {attention.length > 0 ? (
        <section className="mt-4 rounded-lg border border-line p-4">
          <h2 className="font-bold">{t(TEXT.attention)}</h2>
          <ul className="mt-2 space-y-2">
            {attention.map((result) => (
              <li key={`${result.testId} ${result.subject ?? ""}`}>
                <Chip result={result} lang={lang} /> <span className="font-semibold">{resultTitle(result, lang)}</span>{" "}
                <span className="text-sm text-gray-700">{reasonsOf(result, lang)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.history && data.history.earlierReports > 0 ? (
        <p className="mt-4 rounded-lg border border-line p-3 text-sm">{historyLine(data.history, lang)}</p>
      ) : null}

      {resultsByGroup(report.results).map(({ group, results }) => (
        <section key={group} className="mt-6">
          <h2 className="border-b border-line pb-1 font-bold">{GROUP_TEXT[group][lang]}</h2>
          <ul>
            {results.map((result) => (
              <ResultRow key={`${result.testId} ${result.subject ?? ""}`} result={result} lang={lang} />
            ))}
          </ul>
        </section>
      ))}

      <footer className="mt-8 space-y-1 border-t border-line pt-3 text-xs text-muted">
        <p>
          {t(TEXT.ruleset)} {report.rulesetVersion} · Astly Check {report.appVersion}
        </p>
        <p>{t(TEXT.disclaimer)}</p>
        <p lang="en">Indicative diagnostic only; not manufacturer certification.</p>
      </footer>
    </main>
  );
}
