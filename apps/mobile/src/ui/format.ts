import type { InspectionReport, Language } from '@astly/shared';

export function deviceTitle(report: InspectionReport): string {
  const { marketName, brand, model } = report.device;
  if (marketName) return marketName;
  // Avoid "Android Android SDK built for arm64" when the model already names the brand.
  if (brand && model.toLowerCase().startsWith(brand.toLowerCase())) return model;
  return [brand, model].filter(Boolean).join(' ');
}

export function formatDateTime(iso: string, language: Language): string {
  return new Date(iso).toLocaleString(language === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}
