import {
  GRADE_TEXT,
  GROUP_TEXT,
  LOCK_SUMMARY_DETAIL,
  LOCK_SUMMARY_TEXT,
  SOURCE_TEXT,
  formatMetric,
  reasonText,
  resultTitle,
  statusLabel,
  type Language,
} from './i18n';
import { qrSvg } from './qr';
import { attentionItems, displayStatus, maskImei, resultsByGroup, summarize, type DisplayStatus, type InspectionReport } from './report';
import type { TestResult } from './result';

/**
 * The report as one self-contained HTML page, for expo-print (PDF). No external fonts or images:
 * it must render offline. Thai uses the system font. Colours follow the app: Astly orange for the
 * brand, Atlas green for a pass.
 */

export const REPORT_COLORS = {
  brand: '#F25C20',
  brandStrong: '#C2410C',
  brandSoft: '#FFF1E9',
  green: '#00A651',
  greenStrong: '#007E55',
  greenSoft: '#E6F6EE',
  warning: '#B45309',
  warningSoft: '#FEF3C7',
  fail: '#C81E1E',
  failSoft: '#FDECEC',
  text: '#111827',
  muted: '#5B6472',
  line: '#E3E6EB',
  surface: '#F6F7F9',
} as const;

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const TONE: Record<DisplayStatus, { color: string; soft: string }> = {
  PASS: { color: REPORT_COLORS.greenStrong, soft: REPORT_COLORS.greenSoft },
  WARNING: { color: REPORT_COLORS.warning, soft: REPORT_COLORS.warningSoft },
  FAIL: { color: REPORT_COLORS.fail, soft: REPORT_COLORS.failSoft },
  NOT_TESTED: { color: REPORT_COLORS.muted, soft: REPORT_COLORS.surface },
  NOT_SUPPORTED: { color: REPORT_COLORS.muted, soft: REPORT_COLORS.surface },
  INCONCLUSIVE: { color: REPORT_COLORS.muted, soft: REPORT_COLORS.surface },
  REFERENCE_ONLY: { color: REPORT_COLORS.muted, soft: REPORT_COLORS.surface },
  NO_SIGNAL: { color: REPORT_COLORS.muted, soft: REPORT_COLORS.surface },
};

function formatDate(iso: string, lang: Language): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = lang === 'th' ? d.getFullYear() + 543 : d.getFullYear();
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${year} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function chip(r: TestResult, lang: Language): string {
  const tone = TONE[displayStatus(r)];
  return `<span class="chip" style="color:${tone.color};background:${tone.soft}">${esc(statusLabel(r, lang))}</span>`;
}

function resultRow(r: TestResult, lang: Language): string {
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
    <td class="status">${chip(r, lang)}</td>
    <td><div class="name">${esc(resultTitle(r, lang))}</div>
      ${reasons ? `<div class="reasons">${reasons}</div>` : ''}
      ${metrics ? `<div class="metrics">${metrics}</div>` : ''}</td>
    <td class="source">${esc(SOURCE_TEXT[r.source][lang])}</td>
  </tr>`;
}

export function renderReportHtml(report: InspectionReport, lang: Language): string {
  const summary = summarize(report.results);
  const device = report.device;
  const title = device.marketName ?? [device.brand, device.model].filter(Boolean).join(' ');
  const L = (th: string, en: string) => (lang === 'th' ? th : en);
  const remote = report.remote;

  const groups = resultsByGroup(report.results)
    .map(({ group, results }) => `<h2>${esc(GROUP_TEXT[group][lang])}</h2><table>${results.map((r) => resultRow(r, lang)).join('')}</table>`)
    .join('');

  const attention = attentionItems(report.results);
  const attentionBlock = attention.length
    ? `<div class="attention"><div class="attention-title">${L('รายการที่ควรดูก่อน', 'Look at these first')}</div>${attention
        .map((r) => `<div class="attention-item">${chip(r, lang)} <b>${esc(resultTitle(r, lang))}</b> ${r.reasons.map((c) => esc(reasonText(c, lang))).join(' ')}</div>`)
        .join('')}</div>`
    : '';

  // Only "ready" is green: the inspector's word without an IMEI check is still an unfinished check.
  const lockTone = summary.locks === 'not_ready' ? TONE.WARNING : summary.locks === 'ready' ? TONE.PASS : TONE.NOT_TESTED;
  const coveragePercent = Math.round(summary.coverage * 100);

  const verify = remote
    ? `<div class="verify">
        <div class="qr">${qrSvg(remote.url, { sizePx: 92 })}</div>
        <div>
          <div class="verify-title">${L('ตรวจสอบรายงานฉบับจริง', 'Check the original report')}</div>
          <div>${L('สแกน QR หรือเปิดลิงก์ ผลบน server คือฉบับอ้างอิง ไฟล์ PDF แก้ไขได้', 'Scan the QR or open the link. The copy on the server is the reference; a PDF can be edited.')}</div>
          <div class="mono">${esc(remote.url)}</div>
        </div>
      </div>`
    : `<div class="banner">${L(
        'รายงานนี้สร้างในเครื่องและยังไม่ได้ส่งขึ้น server จึงยังตรวจสอบย้อนกลับไม่ได้ ข้อมูลในไฟล์แก้ไขได้',
        'Created on the device and not yet sent to the server, so it cannot be checked against an original. The file can be edited.'
      )}</div>`;

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Astly Check ${esc(report.id)}</title>
<style>
  @page { margin: 13mm 12mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, 'Noto Sans Thai', 'Noto Sans', Roboto, sans-serif; color: ${REPORT_COLORS.text}; font-size: 11px; line-height: 1.5; margin: 0; }
  .brandbar { display: flex; justify-content: space-between; align-items: center; padding-bottom: 8px; border-bottom: 3px solid ${REPORT_COLORS.brand}; }
  .brand { font-size: 17px; font-weight: 700; }
  .brand span { color: ${REPORT_COLORS.brand}; }
  .muted { color: ${REPORT_COLORS.muted}; }
  .mono { font-family: 'Courier New', monospace; font-size: 10px; word-break: break-all; }
  header { display: flex; justify-content: space-between; gap: 16px; margin-top: 12px; }
  h1 { font-size: 19px; margin: 0 0 2px; }
  h2 { font-size: 12px; margin: 18px 0 4px; padding-bottom: 3px; border-bottom: 1px solid ${REPORT_COLORS.line}; }
  .date { font-size: 15px; font-weight: 600; }
  .banner { margin-top: 10px; padding: 7px 10px; border: 1px solid ${REPORT_COLORS.warning}; color: ${REPORT_COLORS.warning}; border-radius: 6px; }
  .verify { margin-top: 10px; padding: 8px 10px; border: 1px solid ${REPORT_COLORS.green}; border-radius: 6px; display: flex; gap: 12px; align-items: center; }
  .verify-title { font-weight: 700; color: ${REPORT_COLORS.greenStrong}; }
  .qr { width: 92px; height: 92px; flex: none; }
  .cards { display: flex; gap: 10px; margin-top: 12px; }
  .card { flex: 1; border: 1px solid ${REPORT_COLORS.line}; border-radius: 8px; padding: 10px 12px; }
  .card-label { font-size: 10px; font-weight: 700; color: ${REPORT_COLORS.muted}; }
  .grade-row { display: flex; gap: 12px; align-items: center; margin-top: 4px; }
  .grade { font-size: 30px; font-weight: 700; width: 50px; height: 50px; border-radius: 25px; text-align: center; line-height: 50px; color: #fff; background: ${REPORT_COLORS.brand}; flex: none; }
  .grade.none { background: ${REPORT_COLORS.muted}; }
  .grade-text { font-size: 13px; font-weight: 700; }
  .bar { height: 5px; border-radius: 3px; background: ${REPORT_COLORS.line}; margin-top: 6px; overflow: hidden; }
  .bar div { height: 100%; background: ${REPORT_COLORS.green}; }
  .lock-status { font-size: 13px; font-weight: 700; margin-top: 4px; }
  .attention { margin-top: 12px; border: 1px solid ${REPORT_COLORS.line}; border-radius: 8px; padding: 8px 12px; }
  .attention-title { font-weight: 700; margin-bottom: 4px; }
  .attention-item { padding: 3px 0; }
  table { width: 100%; border-collapse: collapse; }
  tr { page-break-inside: avoid; }
  td { vertical-align: top; padding: 6px 4px; border-bottom: 1px solid ${REPORT_COLORS.surface}; }
  td.status { width: 104px; }
  td.source { width: 104px; color: ${REPORT_COLORS.muted}; text-align: right; }
  .chip { display: inline-block; padding: 1px 8px; border-radius: 10px; font-weight: 700; font-size: 10px; white-space: nowrap; }
  .name { font-weight: 600; }
  .metrics { font-family: 'Courier New', monospace; font-size: 9.5px; color: ${REPORT_COLORS.muted}; }
  .reasons { color: #374151; }
  footer { margin-top: 22px; border-top: 1px solid ${REPORT_COLORS.line}; padding-top: 8px; color: ${REPORT_COLORS.muted}; font-size: 10px; }
</style>
</head>
<body>
<div class="brandbar">
  <div class="brand"><span>Astly</span> Check</div>
  <div class="muted">${L('รายงานตรวจสภาพเครื่อง', 'Device inspection report')}</div>
</div>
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
${verify}
${device.isEmulator ? `<div class="banner">${L('ตรวจบนเครื่องจำลอง ไม่ใช่ฮาร์ดแวร์จริง', 'Run on an emulator, not real hardware.')}</div>` : ''}
<div class="cards">
  <div class="card">
    <div class="card-label">${L('สภาพเครื่อง', 'Condition')}</div>
    <div class="grade-row">
      <div class="grade${summary.grade ? '' : ' none'}">${summary.grade ?? '-'}</div>
      <div>
        <div class="grade-text">${esc(summary.grade ? GRADE_TEXT[summary.grade][lang] : L('ตรวจไม่ครบพอจะให้เกรด', 'Too few items tested to grade'))}</div>
        <div>${L('ผ่าน', 'Pass')} ${summary.passed} · ${L('ควรตรวจซ้ำ', 'Warning')} ${summary.warnings} · ${L('ไม่ผ่าน', 'Fail')} ${summary.failed}</div>
      </div>
    </div>
    <div class="bar"><div style="width:${coveragePercent}%"></div></div>
    <div class="muted">${L('ตรวจได้', 'Coverage')} ${coveragePercent}% · ${L('ไม่ได้ตรวจหรือสรุปไม่ได้', 'Untested or inconclusive')} ${summary.untested} · ${L('ยังไม่มีค่าอ้างอิง', 'No reference yet')} ${summary.referenceOnly}</div>
  </div>
  <div class="card">
    <div class="card-label">${L('ล็อกและกรรมสิทธิ์', 'Locks and ownership')}</div>
    <div class="lock-status" style="color:${lockTone.color}">${esc(LOCK_SUMMARY_TEXT[summary.locks][lang])}</div>
    <div>${esc(LOCK_SUMMARY_DETAIL[summary.locks][lang])}</div>
  </div>
</div>
${attentionBlock}
${groups}
<footer>
  <div>${L('เกณฑ์ตัดสิน', 'Ruleset')} ${esc(report.rulesetVersion)}</div>
  <div>${L(
    'ผลตรวจเบื้องต้นจากแอพ ไม่ใช่การรับรองจากผู้ผลิต รายงานนี้ไม่ได้ตรวจภาระหนี้และไม่ได้รับรองกรรมสิทธิ์ของเครื่อง',
    'Results come from the app; they are not a manufacturer certification. This report does not check debts and does not certify ownership.'
  )}</div>
  <div>Indicative diagnostic only; not manufacturer certification.</div>
</footer>
</body>
</html>`;
}
