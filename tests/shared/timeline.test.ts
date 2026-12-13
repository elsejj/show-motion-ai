import { describe, expect, test } from "bun:test";
import {
  computeDeckTimeline,
  computeLeadInFrames,
  computeSceneFrameMetrics,
  computeTailPaddingFrames,
  mapAnchorsToVisualCues,
  mockHydrate,
  splitCaptions,
} from "../../src/shared/hydration";
import { createDefaultMeta, createDefaultScene, createSampleDeckDraftIR } from "../../src/shared/ir";
import { parseNarration } from "../../src/shared/narration";

describe("timeline math & anti-bleed invariants", () => {
  test("leadInFrames and tailPaddingFrames satisfy anti-bleed invariants at 30fps and 60fps", () => {
    expect(computeLeadInFrames(30)).toBe(6);
    expect(computeLeadInFrames(60)).toBe(12);

    const m30Fade = computeSceneFrameMetrics(3000, "fade", false, 30);
    expect(m30Fade.leadInFrames).toBe(6);
    expect(m30Fade.transitionDurationFrames).toBe(15);
    expect(m30Fade.tailPaddingFrames).toBe(21); // 15 + 6
    expect(m30Fade.tailPaddingFrames).toBeGreaterThanOrEqual(
      m30Fade.transitionDurationFrames + 6,
    );
    expect(m30Fade.durationInFrames).toBe(6 + 90 + 21);

    const m30None = computeSceneFrameMetrics(3000, "none", false, 30);
    expect(m30None.transitionDurationFrames).toBe(0);
    expect(m30None.tailPaddingFrames).toBe(9);

    const m60Fade = computeSceneFrameMetrics(2000, "wipe", false, 60);
    expect(m60Fade.leadInFrames).toBe(12);
    expect(m60Fade.transitionDurationFrames).toBe(30);
    expect(m60Fade.tailPaddingFrames).toBe(42);
    expect(computeTailPaddingFrames(0, 60)).toBe(18);
  });

  test("TransitionSeries overlap deduction keeps totalDurationInFrames exact", () => {
    const finalIR = mockHydrate(createSampleDeckDraftIR());
    const scenes = finalIR.scenes;

    for (let i = 1; i < scenes.length; i++) {
      const prev = scenes[i - 1]!;
      const cur = scenes[i]!;
      expect(cur.startFrame).toBe(
        prev.startFrame + prev.durationInFrames - prev.transitionDurationFrames,
      );
    }

    const last = scenes.at(-1)!;
    expect(last.transitionDurationFrames).toBe(0);
    expect(finalIR.meta.totalDurationInFrames).toBe(
      last.startFrame + last.durationInFrames,
    );

    // Also verify computeDeckTimeline recomputation matches
    const recomputed = computeDeckTimeline(
      createDefaultMeta({ fps: 30 }),
      scenes,
    );
    expect(recomputed.meta.totalDurationInFrames).toBe(
      finalIR.meta.totalDurationInFrames,
    );
  });

  test("mapAnchorsToVisualCues sorts same-frame show before mark and clamps bounds", () => {
    const scene = createDefaultScene("statement");
    scene.narration = "[show:stmt_main][mark:stmt_mark]这是核心观点演示文本。";
    const parsed = parseNarration(scene.narration);
    const cues = mapAnchorsToVisualCues(
      parsed,
      scene,
      [
        {
          index: 0,
          text: parsed.cleanText,
          durationMs: 2000,
          pauseAfterMs: 0,
          wordTimings: [],
        },
      ],
      6,
      60,
      30,
    );
    expect(cues).toHaveLength(2);
    expect(cues[0]!.frame).toBe(cues[1]!.frame);
    expect(cues[0]!.action).toBe("show");
    expect(cues[1]!.action).toBe("mark");
    expect(cues[1]!.style).toBe("highlight");
  });

  test("splitCaptions breaks long clauses safely and remains non-overlapping", () => {
    const captions = splitCaptions(
      [
        {
          index: 0,
          text: "第一句短句。这是一个非常长并且没有标点断句的连续说明文字用来测试智能切分逻辑，结尾。",
          durationMs: 6000,
          pauseAfterMs: 0,
          wordTimings: [],
        },
      ],
      0,
      6,
      30,
    );
    expect(captions.length).toBeGreaterThanOrEqual(3);
    let prevEnd = 0;
    for (const cap of captions) {
      expect(cap.startFrame).toBeGreaterThanOrEqual(prevEnd);
      expect(cap.endFrame).toBeGreaterThan(cap.startFrame);
      prevEnd = cap.endFrame;
    }
  });

  test("maps table show and mark cues in chronological order", () => {
    const scene = createDefaultScene("table");
    const parsed = parseNarration(scene.narration);
    const cues = mapAnchorsToVisualCues(
      parsed,
      scene,
      [
        {
          index: 0,
          text: parsed.cleanText,
          durationMs: 6000,
          pauseAfterMs: 0,
          wordTimings: [],
        },
      ],
      6,
      180,
      30,
    );
    expect(cues.map((c) => `${c.action}:${c.targetId}`)).toEqual([
      "mark:hl_col_cached",
      "show:row_latency",
      "mark:hl_row_latency",
      "show:row_asset",
      "mark:hl_cell_asset",
    ]);
    expect(cues[0]!.style).toBe("highlight");
  });

  test("computeSceneFrameMetrics honors holdAfterMs and minDurationMs", () => {
    const base = computeSceneFrameMetrics(1000, "fade", false, 30);
    // leadIn(6) + audio(30) + tail(21) = 57 frames (1900ms)
    expect(base.durationInFrames).toBe(57);

    const withHold = computeSceneFrameMetrics(1000, "fade", false, 30, {
      holdAfterMs: 1500,
    });
    expect(withHold.tailPaddingFrames).toBe(base.tailPaddingFrames + 45);
    expect(withHold.durationInFrames).toBe(base.durationInFrames + 45);

    const withMin = computeSceneFrameMetrics(1000, "fade", false, 30, {
      minDurationMs: 4000,
    });
    expect(withMin.durationInFrames).toBe(120);
  });
});
