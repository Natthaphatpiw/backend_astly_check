import {
  GRADE_TEXT,
  GROUP_TEXT,
  LOCK_SUMMARY_TEXT,
  REFERENCE_ONLY_TEXT,
  SOURCE_TEXT,
  STATUS_TEXT,
  formatMetric,
  reasonText,
  testName,
  type Language,
} from './i18n';
import { isReferenceOnly, maskImei, resultsByGroup, summarize, type InspectionReport } from './report';
import type { TestResult } from './result';

/**
 * The report as one self-contained HTML page, for expo-print (PDF) and later the web page.
 * No external fonts or images: it must render offline. Thai uses the system font.
 */

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const STATUS_COLOR: Record<string, string> = {
  PASS: '#0F766E',
  WARNING: '#B45309',
  FAIL: '#B91C1C',
  NOT_TESTED: '#6B7280',
  NOT_SUPPORTED: '#6B7280',
  INCONCLUSIVE: '#6B7280',
};

function statusLabel(r: TestResult, lang: Language): string {
  return isReferenceOnly(r) ? REFERENCE_ONLY_TEXT[lang] : STATUS_TEXT[r.status][lang];
}

function formatDate(iso: string, lang: Language): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = lang === 'th' ? d.getFullYear() + 543 : d.getFullYear();
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${year} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function renderReportHtml(report: InspectionReport, lang: Language): string {
  const summary = summarize(report.results);
  const device = report.device;
  const title = device.marketName ?? [device.brand, device.model].filter(Boolean).join(' ');
  const L = (th: string, en: string) => (lang === 'th' ? th : en);

  const rows = resultsByGroup(report.results)
    .map(({ group, results }) => {
      const body = results
        .map((r) => {
          const metrics = Object.entries(r.metrics)
            .filter(([, v]) => v != null && v !== '' && r.status !== 'NOT_SUPPORTED')
            .slice(0, 6)
            .map(([k, v]) => {
              const m = formatMetric(k, v, lang);
              return `${esc(m.label)}: ${esc(m.value)}`;
            })
            .join(' · ');
          const reasons = r.reasons.map((code) => esc(reasonText(code, lang))).join(' ');
          return `<tr>
            <td class="status" style="color:${STATUS_COLOR[r.status]}">${esc(statusLabel(r, lang))}</td>
            <td><div class="name">${esc(testName(r.testId, lang))}${r.subject ? ` <span class="subject">${esc(r.subject)}</span>` : ''}</div>
              ${metrics ? `<div class="metrics">${metrics}</div>` : ''}
              ${reasons ? `<div class="reasons">${reasons}</div>` : ''}</td>
            <td class="source">${esc(SOURCE_TEXT[r.source][lang])}</td>
          </tr>`;
        })
        .join('');
      return `<h2>${esc(GROUP_TEXT[group][lang])}</h2><table>${body}</table>`;
    })
    .join('');

  const gradeBlock = summary.grade
    ? `<div class="grade">${summary.grade}</div><div class="grade-text">${esc(GRADE_TEXT[summary.grade][lang])}</div>`
    : `<div class="grade-text">${L('ตรวจไม่ครบพอจะให้เกรด', 'Too few items tested to grade')}</div>`;

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Astly Check ${esc(report.id)}</title>
<style>
  @page { margin: 14mm 12mm; }
  body { font-family: -apple-system, 'Noto Sans Thai', 'Noto Sans', Roboto, sans-serif; color: #111827; font-size: 11px; line-height: 1.5; }
  header { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #111827; padding-bottom: 10px; }
  h1 { font-size: 18px; margin: 0 0 2px; }
  h2 { font-size: 12px; margin: 18px 0 4px; padding-bottom: 3px; border-bottom: 1px solid #D1D5DB; text-transform: none; }
  .muted { color: #6B7280; }
  .date { font-size: 15px; font-weight: 600; }
  .banner { margin-top: 10px; padding: 6px 10px; border: 1px solid #B45309; color: #92400E; border-radius: 4px; }
  .summary { display: flex; gap: 18px; align-items: center; margin-top: 12px; }
  .grade { font-size: 36px; font-weight: 700; width: 54px; height: 54px; border: 2px solid #111827; border-radius: 8px; text-align: center; line-height: 54px; }
  .grade-text { font-size: 13px; font-weight: 600; }
  .counts span { margin-right: 12px; }
  table { width: 100%; border-collapse: collapse; }
  td { vertical-align: top; padding: 5px 4px; border-bottom: 1px solid #F3F4F6; }
  td.status { width: 92px; font-weight: 600; }
  td.source { width: 110px; color: #6B7280; text-align: right; }
  .name { font-weight: 600; }
  .subject { font-weight: 400; color: #6B7280; }
  .metrics { font-family: 'Courier New', monospace; font-size: 10px; color: #374151; }
  .reasons { color: #4B5563; }
  footer { margin-top: 22px; border-top: 1px solid #D1D5DB; padding-top: 8px; color: #6B7280; font-size: 10px; }
</style>
</head>
<body>
<header>
  <div>
    <h1>${esc(title)}</h1>
    <div class="muted">${esc(device.model)} · ${esc(device.osName)} ${esc(device.osVersion)}</div>
    <div class="muted">Inspection ID: ${esc(report.id)}</div>
    ${report.referenceId ? `<div class="muted">Reference ID: ${esc(report.referenceId)}</div>` : ''}
    ${report.imei ? `<div class="muted">IMEI: ${esc(maskImei(report.imei))}</div>` : ''}
  </div>
  <div style="text-align:right">
    <div class="muted">${L('วันที่ตรวจ', 'Inspected')}</div>
    <div class="date">${esc(formatDate(report.finishedAt ?? report.createdAt, lang))}</div>
    <div class="muted">Astly Check ${esc(report.appVersion)}</div>
  </div>
</header>
<div class="banner">${L(
    'รายงานนี้สร้างในเครื่องและยังไม่ได้ยืนยันกับ server ข้อมูลในไฟล์แก้ไขได้',
    'Created on the device and not yet verified with the server; the file can be edited.'
  )}${device.isEmulator ? ` ${L('ตรวจบนเครื่องจำลอง ไม่ใช่ฮาร์ดแวร์จริง', 'Run on an emulator, not real hardware.')}` : ''}</div>
<div class="summary">
  ${gradeBlock}
  <div class="counts">
    <div><span>${L('ผ่าน', 'Pass')} ${summary.passed}</span><span>${L('ควรตรวจซ้ำ', 'Warning')} ${summary.warnings}</span><span>${L('ไม่ผ่าน', 'Fail')} ${summary.failed}</span></div>
    <div class="muted">${L('ตรวจได้', 'Coverage')} ${Math.round(summary.coverage * 100)}% · ${L('ไม่ได้ตรวจหรือสรุปไม่ได้', 'Untested or inconclusive')} ${summary.untested} · ${L('ยังไม่มีค่าอ้างอิง', 'No reference yet')} ${summary.referenceOnly}</div>
    <div>${L('ล็อกและกรรมสิทธิ์', 'Locks and ownership')}: <b>${esc(LOCK_SUMMARY_TEXT[summary.locks][lang])}</b></div>
  </div>
</div>
${rows}
<footer>
  <div>${L('เกณฑ์ตัดสิน', 'Ruleset')} ${esc(report.rulesetVersion)}</div>
  <div>${L(
    'ผลตรวจเบื้องต้นจากแอพ ไม่ใช่การรับรองจากผู้ผลิต รายงานนี้ไม่ได้ตรวจภาระหนี้และกรรมสิทธิ์ของเครื่อง',
    'Results come from the app; they are not a manufacturer certification. This report does not check debts or ownership.'
  )}</div>
  <div>Indicative diagnostic only; not manufacturer certification.</div>
</footer>
</body>
</html>`;
}
