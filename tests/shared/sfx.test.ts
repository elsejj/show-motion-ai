import { describe, expect, test } from "bun:test";
import {
  dbToLinear,
  getSfxDurationInFrames,
  planSceneSfxEvents,
  resolveSfxEventVolumeLinear,
  resolveSfxVolumeLinear,
} from "../../src/remotion/primitives/SfxTrack";

describe("SFX cue scheduler & dB volume math", () => {
  test("dbToLinear and resolveSfxVolumeLinear convert and clamp dB bounds", () => {
    expect(dbToLinear(-20)).toBeCloseTo(0.1, 6);
    expect(dbToLinear(0)).toBeCloseTo(1, 6);
    expect(dbToLinear(-60)).toBe(0);

    expect(resolveSfxVolumeLinear(undefined)).toBeCloseTo(0.1, 6);
    expect(resolveSfxVolumeLinear(-20)).toBeCloseTo(0.1, 6);
    // Clamped to [-36, -6]
    expect(resolveSfxVolumeLinear(-2)).toBeCloseTo(dbToLinear(-6), 6);
    expect(resolveSfxVolumeLinear(-50)).toBeCloseTo(dbToLinear(-36), 6);
  });

  test("planSceneSfxEvents maps show/mark/zoom cues and enforces cooldown deduplication", () => {
    const events30 = planSceneSfxEvents(
      {
        transition: "fade",
        durationInFrames: 180,
        cues: [
          { frame: 10, action: "show", targetId: "step_1" },
          { frame: 15, action: "show", targetId: "step_2" }, // 5f < 12f cooldown -> skipped
          { frame: 21, action: "mark", targetId: "m1", style: "highlight" }, // 11f < 12f -> skipped
          { frame: 22, action: "mark", targetId: "m2", style: "underline" }, // 12f >= 12f -> kept
          { frame: 40, action: "mark", targetId: "m3", style: "zoom" },
        ],
      },
      30,
      { sceneIndex: 0 },
    );

    expect(events30).toEqual([
      { frame: 10, kind: "pop", targetId: "step_1" },
      { frame: 22, kind: "tick", targetId: "m2" },
      { frame: 40, kind: "zoom", targetId: "m3" },
    ]);

    // At 60fps, cooldown is 24 frames (0.4 * 60)
    const events60 = planSceneSfxEvents(
      {
        transition: "none",
        durationInFrames: 360,
        cues: [
          { frame: 12, action: "show", targetId: "a" },
          { frame: 35, action: "show", targetId: "b" }, // 23f < 24f -> skipped
          { frame: 36, action: "show", targetId: "c" }, // 24f >= 24f -> kept
        ],
      },
      60,
      { sceneIndex: 1, hasIncomingTransition: false },
    );

    expect(events60).toEqual([
      { frame: 12, kind: "pop", targetId: "a" },
      { frame: 36, kind: "pop", targetId: "c" },
    ]);
  });

  test("planSceneSfxEvents adds transition whoosh only for sceneIndex > 0 with incoming transition", () => {
    const baseScene = {
      transition: "slide-left" as const,
      durationInFrames: 120,
      cues: [{ frame: 10, action: "show" as const, targetId: "s1" }],
    };

    const firstScene = planSceneSfxEvents(baseScene, 30, {
      sceneIndex: 0,
      hasIncomingTransition: true,
    });
    expect(firstScene.some((e) => e.kind === "whoosh")).toBe(false);

    const secondScene = planSceneSfxEvents(baseScene, 30, {
      sceneIndex: 1,
      hasIncomingTransition: true,
    });
    expect(secondScene[0]).toEqual({ frame: 0, kind: "whoosh" });
    expect(secondScene[1]).toEqual({ frame: 10, kind: "pop", targetId: "s1" });

    const disabledWhoosh = planSceneSfxEvents(baseScene, 30, {
      sceneIndex: 1,
      hasIncomingTransition: true,
      enableTransitionWhoosh: false,
    });
    expect(disabledWhoosh.some((e) => e.kind === "whoosh")).toBe(false);
  });

  test("getSfxDurationInFrames bounds SFX sequences below cue cooldown and within remaining frames", () => {
    for (const fps of [30, 60]) {
      const cooldownFrames = Math.round(0.4 * fps);
      for (const kind of ["pop", "tick", "zoom", "whoosh", "impact"] as const) {
        const dur = getSfxDurationInFrames(kind, fps);
        expect(dur).toBeGreaterThanOrEqual(1);
        expect(dur).toBeLessThan(cooldownFrames);
      }
    }

    expect(getSfxDurationInFrames("whoosh", 30, 3)).toBe(3);
    expect(getSfxDurationInFrames("pop", 30, 0)).toBe(1);
  });

  test("planSceneSfxEvents supports explicit sfx overrides, impact cooldown bypass, gainDbOffset, and none suppression", () => {
    const events = planSceneSfxEvents(
      {
        transition: "none",
        durationInFrames: 180,
        cues: [
          { frame: 10, action: "show", targetId: "c1" },
          { frame: 14, action: "mark", targetId: "m_none", style: "highlight", sfx: "none" },
          { frame: 16, action: "mark", targetId: "m_impact", style: "zoom", sfx: "impact" },
          { frame: 16, action: "mark", targetId: "m_same_frame", style: "underline", sfx: "impact" },
          { frame: 40, action: "mark", targetId: "m_pop", style: "underline", sfx: "pop" },
        ],
      },
      30,
      { sceneIndex: 0, hasIncomingTransition: false },
    );

    expect(events).toEqual([
      { frame: 10, kind: "pop", targetId: "c1" },
      { frame: 16, kind: "impact", targetId: "m_impact", gainDbOffset: 4 },
      { frame: 40, kind: "pop", targetId: "m_pop" },
    ]);

    expect(resolveSfxEventVolumeLinear(-20, 4)).toBeCloseTo(dbToLinear(-16), 6);
    expect(resolveSfxEventVolumeLinear(-6, 10)).toBeCloseTo(dbToLinear(0), 6);
  });
});
