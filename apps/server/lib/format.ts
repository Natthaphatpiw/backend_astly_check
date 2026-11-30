import type { Language } from "@astly/shared";

// Thailand has one time zone and no daylight saving, so a fixed offset is exact and the page
// renders the same on any server.
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

function parts(iso: string): { day: string; month: string; year: number; time: string } {
  const d = new Date(Date.parse(iso) + BANGKOK_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    day: pad(d.getUTCDate()),
    month: pad(d.getUTCMonth() + 1),
    year: d.getUTCFullYear(),
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
  };
}

/** Date in Thailand as dd/mm/yyyy, with the Buddhist year in Thai like the PDF report. */
export function formatBangkokDate(iso: string, language: Language): string {
  const { day, month, year } = parts(iso);
  return `${day}/${month}/${language === "th" ? year + 543 : year}`;
}

/** Date and time in Thailand. The suffix says which clock it is, since readers may be elsewhere. */
export function formatBangkokDateTime(iso: string, language: Language): string {
  const { time } = parts(iso);
  return `${formatBangkokDate(iso, language)} ${time} ${language === "th" ? "น." : "(UTC+7)"}`;
}
