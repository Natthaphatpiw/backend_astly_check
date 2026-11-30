import type { TestResult } from "@astly/shared";

import type { ImeiHistory, InspectionRecord, ReportStore } from "./store";

/** ReportStore kept in memory, for unit tests. Mirrors the unique keys of the real tables. */
export class MemoryReportStore implements ReportStore {
  readonly inspections = new Map<string, InspectionRecord>();
  readonly results = new Map<string, TestResult[]>();

  async findById(id: string): Promise<InspectionRecord | null> {
    return this.inspections.get(id) ?? null;
  }

  async findByCode(shortCode: string): Promise<InspectionRecord | null> {
    for (const record of this.inspections.values()) {
      if (record.shortCode === shortCode) return record;
    }
    return null;
  }

  async insertInspection(record: InspectionRecord): Promise<"created" | "id_taken" | "code_taken"> {
    if (this.inspections.has(record.id)) return "id_taken";
    if (await this.findByCode(record.shortCode)) return "code_taken";
    // A copy, as a database would keep: later changes to the caller's object must not leak in.
    this.inspections.set(record.id, structuredClone(record));
    return "created";
  }

  async insertResults(inspectionId: string, results: TestResult[]): Promise<void> {
    if (!this.inspections.has(inspectionId)) throw new Error("inspection does not exist");
    this.results.set(inspectionId, structuredClone(results));
  }

  async delete(id: string): Promise<void> {
    this.inspections.delete(id);
    this.results.delete(id);
  }

  async countByImeiHash(imeiHash: string, options: { excludeId: string; before: string }): Promise<ImeiHistory> {
    const earlier = [...this.inspections.values()]
      .filter((r) => r.imeiHash === imeiHash && r.state === "finalized" && r.id !== options.excludeId)
      .filter((r) => Date.parse(r.finalizedAt) < Date.parse(options.before))
      .map((r) => r.finalizedAt)
      .sort();
    return { earlierReports: earlier.length, lastAt: earlier.at(-1) ?? null };
  }
}
