import { describe, expect, test } from "bun:test";
import { mockHydrate } from "../../src/shared/hydration/mock-hydrator";
import { createDefaultMeta, createDefaultScene } from "../../src/shared/ir/defaults";
import { formatSrtTimestamp, generateSRT, parseNarration } from "../../src/shared/narration";

describe("parseNarration", () => {
  test("strips cue tags cleanly without leaving stray CJK spaces", () => {
    const parsed = parseNarration("我们 [show:step_1] 开始 [mark:m1] 讲解核心原理。");
    expect(parsed.cleanText).toBe("我们开始讲解核心原理。");
    expect(parsed.unknownTags).toEqual([]);
    expect(parsed.segments).toHaveLength(1);
    expect(parsed.segments[0]!.text).toBe("我们开始讲解核心原理。");
    expect(parsed.anchors).toEqual([
      {
        action: "show",
        targetId: "step_1",
        charOffset: 2,
        segmentIndex: 0,
        localCharOffset: 2,
      },
      {
        action: "mark",
        targetId: "m1",
        charOffset: 4,
        segmentIndex: 0,
        localCharOffset: 4,
      },
    ]);
  });

  test("preserves single space between ASCII words across stripped tags", () => {
    const parsed = parseNarration("Hello [mark:m1] world and [show:s1] TypeScript.");
    expect(parsed.cleanText).toBe("Hello world and TypeScript.");
    expect(parsed.anchors[0]).toMatchObject({
      action: "mark",
      targetId: "m1",
      charOffset: 6,
      localCharOffset: 6,
    });
    expect(parsed.cleanText.slice(6, 11)).toBe("world");
  });

  test("handles leading, trailing, and consecutive pause tags", () => {
    const parsed = parseNarration(
      "[pause:300ms][show:s1]第一段内容。[pause:250ms][pause:350ms]第二段内容。[pause:400ms][show:s2]",
    );
    expect(parsed.leadingPauseMs).toBe(300);
    expect(parsed.totalPauseMs).toBe(1300);
    expect(parsed.segments).toHaveLength(2);
    expect(parsed.segments[0]).toMatchObject({
      index: 0,
      text: "第一段内容。",
      pauseAfterMs: 600,
      globalStartCharOffset: 0,
    });
    expect(parsed.segments[1]).toMatchObject({
      index: 1,
      text: "第二段内容。",
      pauseAfterMs: 400,
      globalStartCharOffset: 6,
    });
    expect(parsed.anchors[0]).toMatchObject({
      targetId: "s1",
      segmentIndex: 0,
      localCharOffset: 0,
      charOffset: 0,
    });
    // Trailing anchor clamps to end of last segment
    expect(parsed.anchors[1]).toMatchObject({
      targetId: "s2",
      segmentIndex: 1,
      localCharOffset: 6,
      charOffset: 12,
    });
  });

  test("captures unknown tags and out-of-range pauses", () => {
    const parsed = parseNarration(
      "测试[unknown:123]以及[pause:50ms]和[pause:4500ms]与[unclosed",
    );
    expect(parsed.unknownTags).toEqual(["[unknown:123]", "[unclosed"]);
    expect(parsed.invalidPauses).toEqual([
      { raw: "[pause:50ms]", ms: 50 },
      { raw: "[pause:4500ms]", ms: 4500 },
    ]);
  });

  test("parses [say:speakerId] dialogue turns with automatic speaker turn pause", () => {
    const parsed = parseNarration(
      "[say:host]欢迎收听本期复盘。[say:guest]今天核心矛盾是什么？[pause:400ms][say:host]看资金流就明白。",
    );
    expect(parsed.unknownTags).toEqual([]);
    expect(parsed.speakersUsed).toEqual(["host", "guest"]);
    expect(parsed.segments).toHaveLength(3);
    expect(parsed.segments[0]).toMatchObject({
      index: 0,
      speakerId: "host",
      text: "欢迎收听本期复盘。",
      pauseAfterMs: 180,
    });
    expect(parsed.segments[1]).toMatchObject({
      index: 1,
      speakerId: "guest",
      text: "今天核心矛盾是什么？",
      pauseAfterMs: 400,
    });
    expect(parsed.segments[2]).toMatchObject({
      index: 2,
      speakerId: "host",
      text: "看资金流就明白。",
      pauseAfterMs: 0,
    });
  });
});

describe("generateSRT", () => {
  test("formats HH:MM:SS,mmm and preserves monotonic non-overlapping cues", () => {
    expect(formatSrtTimestamp(0)).toBe("00:00:00,000");
    expect(formatSrtTimestamp(3_661_045)).toBe("01:01:01,045");

    const draft = {
      schemaVersion: "1.0" as const,
      meta: createDefaultMeta({ fps: 30 }),
      scenes: [
        createDefaultScene("cover", "s1"),
        createDefaultScene("statement", "s2"),
      ],
    };
    const finalIR = mockHydrate(draft);
    const srt = generateSRT(finalIR);
    expect(srt.length).toBeGreaterThan(20);

    const timeLines = srt
      .split("\n")
      .filter((line) => line.includes("-->"));
    expect(timeLines.length).toBeGreaterThanOrEqual(2);

    const parseTime = (ts: string) => {
      const m = /^(\d{2}):(\d{2}):(\d{2}),(\d{3})$/.exec(ts.trim());
      expect(m).not.toBeNull();
      return (
        Number(m![1]) * 3_600_000 +
        Number(m![2]) * 60_000 +
        Number(m![3]) * 1_000 +
        Number(m![4])
      );
    };

    let prevEnd = -1;
    for (const line of timeLines) {
      const [startStr, endStr] = line.split("-->");
      const start = parseTime(startStr!);
      const end = parseTime(endStr!);
      expect(end).toBeGreaterThan(start);
      expect(start).toBeGreaterThanOrEqual(prevEnd);
      prevEnd = end;
    }
  });
});
