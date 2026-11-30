import { readFileSync } from "node:fs";

import { REPORT_COLORS } from "@astly/shared";
import { describe, expect, it } from "vitest";

// REPORT_COLORS names that differ from the Tailwind colour: "text-text" would read badly.
const RENAMED: Record<string, string> = { text: "ink" };

describe("web palette", () => {
  it("matches the palette of the PDF report", () => {
    const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    for (const [name, hex] of Object.entries(REPORT_COLORS)) {
      const token = RENAMED[name] ?? name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      const match = new RegExp(`--color-${token}:\\s*(#[0-9a-fA-F]{6});`).exec(css);
      expect(match?.[1]?.toLowerCase(), `--color-${token}`).toBe(hex.toLowerCase());
    }
  });
});
