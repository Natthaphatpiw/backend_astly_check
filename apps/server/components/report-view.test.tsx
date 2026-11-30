import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { findPublicReport, uploadReport, type PublicReport } from "../lib/reports";
import { IMEI, OWNER, REPORT_ID, STRANGER, makeDeps, makeReport, result } from "../lib/testing";
import { ReportView } from "./report-view";

async function publicReport(report = makeReport()): Promise<{ data: PublicReport; deleteCode: string; secrets: string[] }> {
  const deps = makeDeps();
  // An earlier report of the same phone, from another installation.
  await uploadReport({ ...deps, now: () => new Date("2026-11-20T03:00:00.000Z") }, STRANGER, {
    report: makeReport({ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" }),
  });
  const outcome = await uploadReport(deps, OWNER, { report, language: "th" });
  if (!outcome.ok) throw new Error(outcome.message);
  const data = await findPublicReport(deps, outcome.body.code);
  if (!data) throw new Error("the report was not found by its code");
  const record = deps.store.inspections.get(REPORT_ID);
  return {
    data,
    deleteCode: outcome.body.deleteCode ?? "",
    secrets: [IMEI, OWNER, outcome.body.deleteCode ?? "", record?.deleteCodeHash ?? "", record?.imeiHash ?? ""],
  };
}

describe("public report page", () => {
  it("renders the report in Thai", async () => {
    const { data } = await publicReport();
    const html = renderToStaticMarkup(<ReportView data={data} lang="th" />);

    expect(html).toContain('<main lang="th"');
    expect(html).toContain("Pixel 9a");
    expect(html).toContain("GKV4X · Android 16");
    expect(html).toContain("รายงานตรวจสภาพเครื่อง");
    // 09:45 UTC is 16:45 in Thailand; the Buddhist year is used in Thai.
    expect(html).toContain("30/11/2569 16:45 น.");
    expect(html).toContain(data.code);
    expect(html).toContain("STOCK-0042");
    expect(html).toContain("•••••••••••3809");
    expect(html).toContain("ยังไม่ได้ยืนยันด้วย device attestation");
    expect(html).toContain("ลิงก์นี้เปิดได้ถึง 14/12/2569");
    expect(html).toContain("เมื่อ 30/11/2569 17:00 น. หน้านี้คือฉบับที่ server เก็บไว้");
    expect(html).toContain("รายการที่ควรดูก่อน");
    expect(html).toContain("ล็อกและกรรมสิทธิ์");
    expect(html).toContain("มีรายงานก่อนหน้านี้ในระบบ 1 ฉบับ ล่าสุดเมื่อ 20/11/2569 10:00 น.");
    expect(html).toContain("กล้องหลัง มุมกว้าง (23 มม.)");
    expect(html).toContain("Indicative diagnostic only; not manufacturer certification.");
    expect(html).toContain("r2-2026-11-30");
    expect(html).toContain('href="?lang=en"');
    expect(html).not.toContain("<script");
  });

  it("shows every status as a word, not only as a colour", async () => {
    const { data } = await publicReport();
    const html = renderToStaticMarkup(<ReportView data={data} lang="en" />);

    expect(html).toContain('<main lang="en"');
    for (const word of ["Pass", "Warning", "Fail", "Not supported", "No reference yet", "None found"]) {
      expect(html, word).toContain(`>${word}</span>`);
    }
    expect(html).toContain("Confirmed by the inspector; not checked by IMEI");
    expect(html).toContain("This device (matched by IMEI) has 1 earlier report on this system; the latest was on 20/11/2026 10:00 (UTC+7).");
    expect(html).toContain("30/11/2026 16:45 (UTC+7)");
    expect(html).toContain("Uploaded from the Astly Check app on 30/11/2026 17:00 (UTC+7). This page is the copy kept on the server.");
    expect(html).toContain("This link works until 14/12/2026.");
    expect(html).toContain('href="?lang=th"');
    expect(html).toContain("<details");
  });

  it("never shows the IMEI, the owner, or anything that allows deleting", async () => {
    const { data, secrets } = await publicReport();
    for (const lang of ["th", "en"] as const) {
      const html = renderToStaticMarkup(<ReportView data={data} lang={lang} />);
      for (const secret of secrets) {
        expect(secret.length).toBeGreaterThan(10);
        expect(html).not.toContain(secret);
      }
      // Not even the part of the IMEI that the dots stand for.
      expect(html).not.toContain(IMEI.slice(0, 11));
    }
  });

  it("warns about an emulator and leaves out what the report does not have", async () => {
    const report = makeReport({
      referenceId: null,
      imei: null,
      device: { ...makeReport().device, isEmulator: true, marketName: null },
      results: [result("battery")],
    });
    const { data } = await publicReport(report);
    const html = renderToStaticMarkup(<ReportView data={data} lang="en" />);

    expect(html).toContain("Run on an emulator, not real hardware.");
    expect(html).toContain("google GKV4X");
    expect(html).not.toContain("Reference ID");
    expect(html).not.toContain(">IMEI</dt>");
    expect(html).not.toContain("Look at these first");
    expect(html).not.toContain("earlier report");
  });
});
