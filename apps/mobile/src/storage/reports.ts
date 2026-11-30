import { Directory, File, Paths } from 'expo-file-system';

import { InspectionReportSchema, type InspectionReport } from '@astly/shared';

/** Reports are JSON files in the app's document directory, one per inspection. */
function reportsDirectory(): Directory {
  const dir = new Directory(Paths.document, 'inspections');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function reportFile(id: string): File {
  return new File(reportsDirectory(), `${id}.json`);
}

export async function saveReport(report: InspectionReport): Promise<void> {
  const file = reportFile(report.id);
  if (!file.exists) file.create();
  await file.write(JSON.stringify(report));
}

export async function loadReport(id: string): Promise<InspectionReport | null> {
  try {
    const file = reportFile(id);
    if (!file.exists) return null;
    const parsed = InspectionReportSchema.safeParse(JSON.parse(await file.text()));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Newest first. Files that no longer match the schema are skipped. */
export async function listReports(): Promise<InspectionReport[]> {
  const reports: InspectionReport[] = [];
  for (const entry of reportsDirectory().list()) {
    if (!(entry instanceof File) || !entry.name.endsWith('.json')) continue;
    try {
      const parsed = InspectionReportSchema.safeParse(JSON.parse(await entry.text()));
      if (parsed.success) reports.push(parsed.data);
    } catch {
      // Unreadable file: leave it out of the list.
    }
  }
  return reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function deleteReport(id: string): void {
  const file = reportFile(id);
  if (file.exists) file.delete();
}

export function deleteAllReports(): void {
  const dir = new Directory(Paths.document, 'inspections');
  if (dir.exists) dir.delete();
}
