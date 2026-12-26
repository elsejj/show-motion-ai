import { describe, expect, test } from "bun:test";
import {
  computeSeriesDrawProgress,
  computeVisibleXTickIndices,
  resolveComboSeriesRole,
} from "../../src/remotion/scenes/charts/shared";
import { buildChapterTrackState } from "../../src/shared/hydration/chapters";

describe("Chart Wave 2 helpers", () => {
  test("computeVisibleXTickIndices preserves endpoints and priority indices while thinning dense series", () => {
    const small = computeVisibleXTickIndices(8, 10);
    expect(small.size).toBe(8);

    const dense = computeVisibleXTickIndices(250, 10, [62, 180]);
    expect(dense.has(0)).toBe(true);
    expect(dense.has(249)).toBe(true);
    expect(dense.has(62)).toBe(true);
    expect(dense.has(180)).toBe(true);
    expect(dense.size).toBeLessThanOrEqual(10);
    expect(dense.size).toBeGreaterThanOrEqual(6);
  });

  test("computeSeriesDrawProgress uses smooth duration pacing for dense line series or explicit drawDurationMs", () => {
    expect(computeSeriesDrawProgress(5, 30, 10, 60)).toBe(0);
    const mid = computeSeriesDrawProgress(32, 30, 10, 60, 1500);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(computeSeriesDrawProgress(55, 30, 10, 60, 1500)).toBe(1);
  });

  test("resolveComboSeriesRole defaults index 0 to bar/left and others to line/right", () => {
    expect(resolveComboSeriesRole({ id: "s1", name: "成交额" }, 0)).toEqual({
      renderAs: "bar",
      yAxis: "left",
    });
    expect(resolveComboSeriesRole({ id: "s2", name: "上证指数" }, 1)).toEqual({
      renderAs: "line",
      yAxis: "right",
    });
    expect(
      resolveComboSeriesRole(
        { id: "s3", name: "净流入", renderAs: "bar", yAxis: "right" },
        2,
      ),
    ).toEqual({
      renderAs: "bar",
      yAxis: "right",
    });
  });
});

describe("buildChapterTrackState", () => {
  test("groups consecutive scenes by chapter and respects showChapterBar mode", () => {
    const scenes = [
      { chapter: undefined }, // cover
      { chapter: "01 开场" },
      { chapter: "01 开场" },
      { chapter: "02 数据拆解" },
      { chapter: "03 结论" },
    ];

    // Auto hidden when < 2 chapters
    expect(buildChapterTrackState([{ chapter: "唯一章" }], 0)).toBeNull();
    // Forced shown when showChapterBar === true
    expect(buildChapterTrackState([{ chapter: "唯一章" }], 0, true)?.chapters).toHaveLength(1);
    // Forced hidden when showChapterBar === false
    expect(buildChapterTrackState(scenes, 2, false)).toBeNull();

    const coverState = buildChapterTrackState(scenes, 0);
    expect(coverState?.activeChapterIndex).toBe(-1);
    expect(coverState?.chapters).toEqual([
      { label: "01 开场", startIndex: 1, endIndex: 2 },
      { label: "02 数据拆解", startIndex: 3, endIndex: 3 },
      { label: "03 结论", startIndex: 4, endIndex: 4 },
    ]);

    const midState = buildChapterTrackState(scenes, 3);
    expect(midState?.activeChapterIndex).toBe(1);

    const endState = buildChapterTrackState(scenes, 4);
    expect(endState?.activeChapterIndex).toBe(2);
  });
});
