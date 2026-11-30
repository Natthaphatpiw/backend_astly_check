import { RULESET_VERSION, UploadReportResponseSchema, getTestDefinition, type TestResult } from "@astly/shared";
import { describe, expect, it, vi } from "vitest";

import { hashDeleteCode, hashImei } from "./codes";
import { KNOWN_RULESETS, deleteReport, findPublicReport, getReport, uploadReport } from "./reports";
import { MemoryReportStore } from "./store-memory";
import type { InspectionRecord } from "./store";
import { IMEI, NOW, OWNER, REPORT_ID, STRANGER, makeDeps, makeReport, result } from "./testing";

const OTHER_REPORT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

async function upload(deps = makeDeps(), body: unknown = { report: makeReport(), language: "th" }, owner = OWNER) {
  return { deps, outcome: await uploadReport(deps, owner, body) };
}

function created(outcome: Awaited<ReturnType<typeof uploadReport>>) {
  if (!outcome.ok) throw new Error(`expected success, got ${outcome.status} ${outcome.code}: ${outcome.message}`);
  return outcome.body;
}

function failed(outcome: { ok: boolean; status: number; code?: string }) {
  if (outcome.ok) throw new Error(`expected an error, got ${outcome.status}`);
  return { status: outcome.status, code: outcome.code };
}

describe("uploadReport", () => {
  it("uses fixtures the catalogue knows", () => {
    for (const r of makeReport().results) expect(getTestDefinition(r.testId), r.testId).toBeDefined();
  });

  it("stores a finished report and answers with its link and delete code", async () => {
    const { deps, outcome } = await upload();
    expect(outcome.status).toBe(201);
    const body = created(outcome);

    expect(UploadReportResponseSchema.parse(body)).toEqual(body);
    expect(body.id).toBe(REPORT_ID);
    expect(body.code).toMatch(/^[2-9A-HJ-NP-Z]{12}$/);
    expect(body.url).toBe(`https://check.example/r/${body.code}`);
    expect(body.uploadedAt).toBe(NOW.toISOString());
    expect(body.expiresAt).toBe("2026-12-14T10:00:00.000Z");
    expect(body.deleteCode).toMatch(/^[2-9A-HJ-NP-Z]{24}$/);
    expect(body.trustTier).toBe("unverified");
    expect(body.adjusted).toEqual([]);
    expect(body.imeiHistory).toEqual({ earlierReports: 0, lastAt: null });

    const record = deps.store.inspections.get(REPORT_ID);
    expect(record).toMatchObject({
      ownerId: OWNER,
      state: "finalized",
      language: "th",
      trustTier: "unverified",
      rulesetVersion: "r2-2026-11-30",
      lockSummary: "partial",
      imeiLast4: "3809",
    });
    // Only the hash of the delete code is kept.
    expect(record?.deleteCodeHash).toBe(await hashDeleteCode(body.deleteCode ?? ""));
    expect(JSON.stringify(record)).not.toContain(body.deleteCode);
    expect(deps.store.results.get(REPORT_ID)).toHaveLength(makeReport().results.length);
  });

  it("honours the configured lifetime and the uploader's language", async () => {
    const { deps, outcome } = await upload(makeDeps({ ttlDays: 180 }), { report: makeReport(), language: "en" });
    expect(created(outcome).expiresAt).toBe("2027-05-29T10:00:00.000Z");
    expect(deps.store.inspections.get(REPORT_ID)?.language).toBe("en");
  });

  it("returns the stored copy when the same owner sends the same report again", async () => {
    const { deps, outcome } = await upload();
    const first = created(outcome);

    const again = await uploadReport(deps, OWNER, { report: makeReport(), language: "th" });
    expect(again.status).toBe(200);
    const second = created(again);
    expect(second).toEqual({ ...first, deleteCode: null });
    expect(deps.store.inspections.size).toBe(1);
  });

  it("refuses a report id that belongs to someone else", async () => {
    const { deps } = await upload();
    const outcome = await uploadReport(deps, STRANGER, { report: makeReport(), language: "th" });
    expect(failed(outcome)).toEqual({ status: 403, code: "forbidden" });
    expect(deps.store.inspections.get(REPORT_ID)?.ownerId).toBe(OWNER);
  });

  it("rejects a body that is not an upload request", async () => {
    for (const body of [null, "text", {}, { report: { ...makeReport(), device: { platform: "windows" } } }, { report: makeReport(), language: "fr" }]) {
      const { deps, outcome } = await upload(makeDeps(), body);
      expect(failed(outcome)).toEqual({ status: 400, code: "invalid_request" });
      expect(deps.store.inspections.size).toBe(0);
    }
  });

  it("says which field is wrong, briefly", async () => {
    const { outcome } = await upload(makeDeps(), { report: { ...makeReport(), imei: "12345" } });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.message).toContain("report.imei");
      expect(outcome.message.length).toBeLessThanOrEqual(200);
      // The message goes to logs; it must not repeat what was sent.
      expect(outcome.message).not.toContain("12345");
    }
  });

  it("rejects a report that is not finished", async () => {
    const { deps, outcome } = await upload(makeDeps(), { report: makeReport({ finishedAt: null }) });
    expect(failed(outcome)).toEqual({ status: 400, code: "invalid_request" });
    expect(deps.store.inspections.size).toBe(0);
  });

  it("rejects a report id that is not a UUID", async () => {
    const { outcome } = await upload(makeDeps(), { report: makeReport({ id: "not-a-uuid-at-all" }) });
    expect(failed(outcome)).toEqual({ status: 400, code: "invalid_request" });
  });

  it("stores the id in lower case, as the database does", async () => {
    const { deps, outcome } = await upload(makeDeps(), { report: makeReport({ id: REPORT_ID.toUpperCase() }) });
    expect(created(outcome).id).toBe(REPORT_ID);
    expect(deps.store.inspections.get(REPORT_ID)?.report?.id).toBe(REPORT_ID);
  });

  it("rejects two results for the same item", async () => {
    const results = [result("battery"), result("battery", { status: "FAIL" })];
    const { outcome } = await upload(makeDeps(), { report: makeReport({ results }) });
    expect(failed(outcome)).toEqual({ status: 400, code: "invalid_request" });
  });

  it("resets a provider result sent by the client", async () => {
    const results = [result("battery"), result("imei_lock_check", { source: "THIRD_PARTY", status: "PASS", metrics: { blacklisted: false } })];
    const { deps, outcome } = await upload(makeDeps(), { report: makeReport({ results }) });
    expect(created(outcome).adjusted).toEqual(["imei_lock_check:source_not_accepted"]);

    const record = deps.store.inspections.get(REPORT_ID);
    const expected: Partial<TestResult> = { status: "NOT_TESTED", metrics: {}, reasons: ["provider_not_connected"] };
    expect(record?.report?.results.find((r) => r.testId === "imei_lock_check")).toMatchObject(expected);
    expect(deps.store.results.get(REPORT_ID)?.find((r) => r.testId === "imei_lock_check")).toMatchObject(expected);
    // The lock summary is computed after the reset: a client cannot claim "ready".
    expect(record?.adjusted).toEqual(["imei_lock_check:source_not_accepted"]);
    expect(record?.lockSummary).toBe("incomplete");
  });

  it("does not accept a lock pass the app measured by itself, and drops unknown tests", async () => {
    const results = [result("lock_finance"), result("made_up_test")];
    const { deps, outcome } = await upload(makeDeps(), { report: makeReport({ results }) });
    expect(created(outcome).adjusted).toEqual(["lock_finance:lock_pass_not_accepted", "made_up_test:unknown_test"]);
    const stored = deps.store.inspections.get(REPORT_ID)?.report?.results ?? [];
    expect(stored.map((r) => [r.testId, r.status])).toEqual([["lock_finance", "INCONCLUSIVE"]]);
  });

  it("knows the ruleset the current app scores with", () => {
    // Fails when the ruleset is bumped without a migration that seeds it and an entry in KNOWN_RULESETS.
    expect(KNOWN_RULESETS).toContain(RULESET_VERSION);
  });

  it("keeps the ruleset version only when the server knows it", async () => {
    const { deps, outcome } = await upload(makeDeps(), { report: makeReport({ rulesetVersion: "r9-2031-01-01" }) });
    expect(created(outcome).adjusted).toEqual(["ruleset_unknown"]);
    expect(deps.store.inspections.get(REPORT_ID)?.rulesetVersion).toBeNull();

    const older = await upload(makeDeps(), { report: makeReport({ rulesetVersion: "r1-2026-11-30" }) });
    expect(created(older.outcome).adjusted).toEqual([]);
    expect(older.deps.store.inspections.get(REPORT_ID)?.rulesetVersion).toBe("r1-2026-11-30");
  });

  it("never stores the IMEI, only its keyed hash and last four digits", async () => {
    const { deps, outcome } = await upload();
    const record = deps.store.inspections.get(REPORT_ID);

    expect(record?.report?.imei).toBeNull();
    expect(record?.report?.remote).toBeNull();
    expect(record?.imeiHash).toBe(await hashImei(IMEI, "unit-test-key"));
    expect(record?.imeiLast4).toBe("3809");
    expect(JSON.stringify([...deps.store.inspections.values()])).not.toContain(IMEI);
    expect(JSON.stringify([...deps.store.results.values()])).not.toContain(IMEI);
    expect(JSON.stringify(outcome)).not.toContain(IMEI);
  });

  it("drops link data a client sent inside the report", async () => {
    const remote = { code: "ABCDEFGHJKMN", url: "https://elsewhere.example/r/x", uploadedAt: NOW.toISOString(), expiresAt: null, deleteCode: "secret", trustTier: "attested" };
    const { deps, outcome } = await upload(makeDeps(), { report: { ...makeReport(), remote } });
    expect(created(outcome).trustTier).toBe("unverified");
    expect(deps.store.inspections.get(REPORT_ID)?.report?.remote).toBeNull();
  });

  it("keeps only the last four digits when the server has no hashing key", async () => {
    const { deps, outcome } = await upload(makeDeps({ imeiSecret: null }));
    expect(created(outcome).imeiHistory).toBeNull();
    expect(deps.store.inspections.get(REPORT_ID)).toMatchObject({ imeiHash: null, imeiLast4: "3809" });
  });

  it("stores no IMEI data when none was typed in", async () => {
    const { deps, outcome } = await upload(makeDeps(), { report: makeReport({ imei: null }) });
    expect(created(outcome).imeiHistory).toBeNull();
    expect(deps.store.inspections.get(REPORT_ID)).toMatchObject({ imeiHash: null, imeiLast4: null });
  });

  it("counts earlier reports of the same device, whoever uploaded them", async () => {
    const store = new MemoryReportStore();
    await upload(makeDeps({ store, now: () => new Date("2026-11-01T08:00:00.000Z") }), { report: makeReport() }, STRANGER);
    await upload(makeDeps({ store, now: () => new Date("2026-11-02T08:00:00.000Z") }), { report: makeReport({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", imei: "490154203237518" }) }, STRANGER);

    const { outcome } = await upload(makeDeps({ store }), { report: makeReport({ id: OTHER_REPORT_ID }) });
    expect(created(outcome).imeiHistory).toEqual({ earlierReports: 1, lastAt: "2026-11-01T08:00:00.000Z" });

    // The older report does not count the newer one as "earlier".
    const first = await getReport(makeDeps({ store }), STRANGER, REPORT_ID);
    expect(created(first).imeiHistory).toEqual({ earlierReports: 0, lastAt: null });
  });

  it("removes the inspection again when its results cannot be saved", async () => {
    const store = new MemoryReportStore();
    store.insertResults = async () => {
      throw new Error("database went away");
    };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { outcome } = await upload(makeDeps({ store }));
    log.mockRestore();

    expect(failed(outcome)).toEqual({ status: 500, code: "server_error" });
    expect(store.inspections.size).toBe(0);
  });

  it("picks another code when the first one is taken", async () => {
    const store = new MemoryReportStore();
    const insert = store.insertInspection.bind(store);
    let calls = 0;
    const tried: string[] = [];
    store.insertInspection = async (record: InspectionRecord) => {
      tried.push(record.shortCode);
      return ++calls === 1 ? "code_taken" : insert(record);
    };
    const { outcome } = await upload(makeDeps({ store }));
    expect(created(outcome).code).toBe(tried[1]);
    expect(tried[0]).not.toBe(tried[1]);
  });

  it("returns the winner when the same report arrives twice at once", async () => {
    const store = new MemoryReportStore();
    const first = created((await upload(makeDeps({ store }))).outcome);
    // The second request looked before the first one had inserted.
    store.findById = vi.fn(store.findById.bind(store)).mockResolvedValueOnce(null);

    const second = await uploadReport(makeDeps({ store }), OWNER, { report: makeReport(), language: "th" });
    expect(second.status).toBe(200);
    expect(created(second)).toMatchObject({ code: first.code, deleteCode: null });
    expect(store.inspections.size).toBe(1);
  });
});

describe("getReport", () => {
  it("returns the report to its owner without the delete code", async () => {
    const { deps, outcome } = await upload();
    const got = await getReport(deps, OWNER, REPORT_ID);
    expect(got.status).toBe(200);
    expect(created(got)).toEqual({ ...created(outcome), deleteCode: null });
  });

  it("refuses anyone else and unknown ids", async () => {
    const { deps } = await upload();
    expect(failed(await getReport(deps, STRANGER, REPORT_ID))).toEqual({ status: 403, code: "forbidden" });
    expect(failed(await getReport(deps, OWNER, OTHER_REPORT_ID))).toEqual({ status: 404, code: "not_found" });
    expect(failed(await getReport(deps, OWNER, "nonsense"))).toEqual({ status: 404, code: "not_found" });
  });
});

describe("deleteReport", () => {
  it("lets the owner delete", async () => {
    const { deps } = await upload();
    const outcome = await deleteReport(deps, REPORT_ID, { ownerId: OWNER, deleteCode: null });
    expect(outcome).toEqual({ ok: true, status: 204, body: null });
    expect(deps.store.inspections.size).toBe(0);
    expect(deps.store.results.size).toBe(0);
  });

  it("lets the holder of the delete code delete without signing in", async () => {
    const { deps, outcome } = await upload();
    const deleteCode = created(outcome).deleteCode ?? "";
    const typed = deleteCode.toLowerCase().replace(/(.{4})(?=.)/g, "$1-");
    expect((await deleteReport(deps, REPORT_ID, { ownerId: null, deleteCode: typed })).status).toBe(204);
    expect(deps.store.inspections.size).toBe(0);
  });

  it("accepts the delete code even when another account is signed in", async () => {
    const { deps, outcome } = await upload();
    const deleteCode = created(outcome).deleteCode;
    expect((await deleteReport(deps, REPORT_ID, { ownerId: STRANGER, deleteCode })).status).toBe(204);
  });

  it("refuses a wrong code, another owner, and a request with neither", async () => {
    const { deps, outcome } = await upload();
    const code = created(outcome).code;
    expect(failed(await deleteReport(deps, REPORT_ID, { ownerId: null, deleteCode: "2".repeat(24) }))).toEqual({ status: 403, code: "forbidden" });
    // The public report code is not the delete code.
    expect(failed(await deleteReport(deps, REPORT_ID, { ownerId: null, deleteCode: code }))).toEqual({ status: 403, code: "forbidden" });
    expect(failed(await deleteReport(deps, REPORT_ID, { ownerId: STRANGER, deleteCode: null }))).toEqual({ status: 403, code: "forbidden" });
    expect(failed(await deleteReport(deps, REPORT_ID, { ownerId: null, deleteCode: null }))).toEqual({ status: 401, code: "unauthorized" });
    expect(deps.store.inspections.size).toBe(1);
  });

  it("answers not found for an id that does not exist", async () => {
    const { deps } = await upload();
    expect(failed(await deleteReport(deps, OTHER_REPORT_ID, { ownerId: OWNER, deleteCode: null }))).toEqual({ status: 404, code: "not_found" });
    expect(failed(await deleteReport(deps, "nonsense", { ownerId: OWNER, deleteCode: null }))).toEqual({ status: 404, code: "not_found" });
  });
});

describe("findPublicReport", () => {
  it("finds a report by its code, however the code is typed", async () => {
    const { deps, outcome } = await upload();
    const code = created(outcome).code;

    const found = await findPublicReport(deps, code.toLowerCase());
    expect(found).toMatchObject({ code, language: "th", trustTier: "unverified", imeiLast4: "3809", uploadedAt: NOW.toISOString() });
    expect(found?.report.device.marketName).toBe("Pixel 9a");
    expect(found?.history).toEqual({ earlierReports: 0, lastAt: null });
  });

  it("exposes nothing that identifies the owner or allows deleting", async () => {
    const { deps, outcome } = await upload();
    const body = created(outcome);
    const found = await findPublicReport(deps, body.code);
    const record = deps.store.inspections.get(REPORT_ID);

    const text = JSON.stringify(found);
    expect(text).not.toContain(IMEI);
    expect(text).not.toContain(OWNER);
    expect(text).not.toContain(body.deleteCode);
    expect(text).not.toContain(record?.deleteCodeHash);
    expect(text).not.toContain(record?.imeiHash);
    expect(found?.report.imei).toBeNull();
    expect(found?.report.remote).toBeNull();
  });

  it("stops serving a report once it has expired", async () => {
    const { deps, outcome } = await upload();
    const code = created(outcome).code;
    expect(await findPublicReport({ store: deps.store, now: () => new Date("2026-12-14T09:59:59.000Z") }, code)).not.toBeNull();
    expect(await findPublicReport({ store: deps.store, now: () => new Date("2026-12-14T10:00:00.000Z") }, code)).toBeNull();
  });

  it("does not ask the database about strings that cannot be a code", async () => {
    const { deps } = await upload();
    const findByCode = vi.spyOn(deps.store, "findByCode");
    for (const code of ["doesnotexist1", "", "ABCDEFGHJKM", "ABCDEFGHJKMN'; drop table inspections;--"]) {
      expect(await findPublicReport(deps, code)).toBeNull();
    }
    expect(findByCode).not.toHaveBeenCalled();
    expect(await findPublicReport(deps, "ABCDEFGHJKMN")).toBeNull();
    expect(findByCode).toHaveBeenCalledTimes(1);
  });

  it("does not serve a draft or a report whose stored copy is unreadable", async () => {
    const { deps, outcome } = await upload();
    const code = created(outcome).code;
    const record = deps.store.inspections.get(REPORT_ID);
    if (!record) throw new Error("missing record");

    deps.store.inspections.set(REPORT_ID, { ...record, state: "draft" });
    expect(await findPublicReport(deps, code)).toBeNull();
    deps.store.inspections.set(REPORT_ID, { ...record, report: null });
    expect(await findPublicReport(deps, code)).toBeNull();
  });
});
