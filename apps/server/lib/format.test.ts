import { describe, expect, it } from "vitest";

import { formatBangkokDate, formatBangkokDateTime } from "./format";

describe("dates on the report page", () => {
  it("shows Thailand time with the Buddhist year in Thai", () => {
    expect(formatBangkokDateTime("2026-11-30T10:05:00.000Z", "th")).toBe("30/11/2569 17:05 น.");
    expect(formatBangkokDateTime("2026-11-30T10:05:00.000Z", "en")).toBe("30/11/2026 17:05 (UTC+7)");
  });

  it("moves to the next day after 17:00 UTC", () => {
    expect(formatBangkokDate("2026-12-31T17:00:00.000Z", "en")).toBe("01/01/2027");
    expect(formatBangkokDate("2026-12-31T17:00:00.000Z", "th")).toBe("01/01/2570");
    expect(formatBangkokDate("2026-12-31T16:59:59.000Z", "en")).toBe("31/12/2026");
  });
});
