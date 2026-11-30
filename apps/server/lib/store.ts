import type { Grade, InspectionReport, Language, LockSummary, TestResult } from "@astly/shared";

/**
 * One uploaded report as the server keeps it. `report` is the normalized copy the public page
 * serves: its `imei` and `remote` are always null. The IMEI exists here only as a keyed hash and
 * its last four digits.
 */
export type InspectionRecord = {
  /** Chosen by the app, which makes an upload safe to repeat. */
  id: string;
  shortCode: string;
  deleteCodeHash: string | null;
  ownerId: string;
  state: "draft" | "finalized";
  language: Language;
  trustTier: "unverified" | "attested";
  /** Null when the app sent a version this server does not know. */
  rulesetVersion: string | null;
  grade: Grade | null;
  /** 0-100. */
  coveragePercent: number;
  lockSummary: LockSummary | null;
  imeiHash: string | null;
  imeiLast4: string | null;
  adjusted: string[];
  finalizedAt: string;
  expiresAt: string | null;
  /** Null only when a stored report no longer matches the schema. */
  report: InspectionReport | null;
};

export type ImeiHistory = { earlierReports: number; lastAt: string | null };

/**
 * The database as the request logic sees it. The Supabase implementation is the real one; the
 * in-memory one lets the logic be tested without Next or a database.
 */
export interface ReportStore {
  findById(id: string): Promise<InspectionRecord | null>;
  findByCode(shortCode: string): Promise<InspectionRecord | null>;
  /** Says which unique value was taken instead of throwing, so the caller can react to each. */
  insertInspection(record: InspectionRecord): Promise<"created" | "id_taken" | "code_taken">;
  insertResults(inspectionId: string, results: TestResult[]): Promise<void>;
  /** Removes the inspection and everything that hangs off it. */
  delete(id: string): Promise<void>;
  /** Finalized reports of the same device, other than `excludeId`, finalized before `before`. */
  countByImeiHash(imeiHash: string, options: { excludeId: string; before: string }): Promise<ImeiHistory>;
}
