import { describe, expect, test } from "bun:test";
import {
  formatCountUpValue,
  parseCountUpValue,
} from "../../src/remotion/scenes/MetricsScene";

describe("MetricsScene count-up formatting", () => {
  test("parses and interpolates numeric values while preserving prefix, sign, commas, decimals, and suffix", () => {
    expect(formatCountUpValue("552.1", 0)).toBe("0.0");
    expect(formatCountUpValue("552.1", 0.5)).toBe("276.1");
    expect(formatCountUpValue("552.1", 1)).toBe("552.1");

    // Avoid "-0.00%" glitch at progress 0
    expect(formatCountUpValue("-26.41%", 0)).toBe("0.00%");
    expect(formatCountUpValue("-26.41%", 0.5)).toBe("-13.21%");
    expect(formatCountUpValue("-26.41%", 1)).toBe("-26.41%");

    expect(formatCountUpValue("79.6", 0.5)).toBe("39.8");
    expect(formatCountUpValue("1,234.56", 0.5)).toBe("617.28");
    expect(formatCountUpValue("1,234,567", 1)).toBe("1,234,567");
    expect(formatCountUpValue("+14.2%", 0.5)).toBe("+7.1%");
    expect(formatCountUpValue("¥12.5", 0.5)).toBe("¥6.3");
    expect(formatCountUpValue("552.1万亿", 0.5)).toBe("276.1万亿");

    // Exact original string returned when settled
    expect(formatCountUpValue("+14.10%", 0.9995)).toBe("+14.10%");
  });

  test("passes non-countable ranges, ratios, dates, and versions through unchanged", () => {
    for (const raw of ["2005–2026", "10-20", "Q4", "16:9", "v2.1.0", "N/A"]) {
      expect(parseCountUpValue(raw)).toBeNull();
      expect(formatCountUpValue(raw, 0)).toBe(raw);
      expect(formatCountUpValue(raw, 0.5)).toBe(raw);
      expect(formatCountUpValue(raw, 1)).toBe(raw);
    }
  });
});
