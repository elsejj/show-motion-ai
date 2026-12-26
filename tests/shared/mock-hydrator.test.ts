import { describe, expect, test } from "bun:test";
import {
  computeRegionZoomCameraState,
  computeRegionZoomTarget,
} from "../../src/remotion/scenes/MediaScene";
import {
  canonicalStringify,
  computeAssetHash,
  computeAudioHash,
  computeSceneContentHashSync,
  computeSegmentHash,
  estimateSegmentTiming,
  mockHydrate,
  sha256Hex,
  sha256HexSync,
} from "../../src/shared/hydration";
import { createDefaultMeta, createDefaultScene, createSampleDeckDraftIR } from "../../src/shared/ir";

describe("canonical hash & three-layer cache isolation", () => {
  test("canonicalStringify ignores key ordering and sha256HexSync matches WebCrypto", async () => {
    const objA = { b: 2, a: { y: true, x: "hello", z: undefined } };
    const objB = { a: { x: "hello", y: true }, b: 2 };
    expect(canonicalStringify(objA)).toBe(canonicalStringify(objB));

    const sample = canonicalStringify(objA);
    expect(sha256HexSync(sample)).toBe(await sha256Hex(sample));
  });

  test("editing narration changes audioHash and contentHash without altering assetHash", async () => {
    const deck = createSampleDeckDraftIR();
    const mediaScene = deck.scenes.find((s) => s.type === "media")!;
    const asset = mediaScene.assets![0]!;

    const audioBefore = await computeAudioHash(deck.meta, mediaScene.narration);
    const assetBefore = await computeAssetHash(deck.meta, asset);
    const contentBefore = computeSceneContentHashSync(deck.meta, mediaScene);

    const editedScene = {
      ...mediaScene,
      narration: `${mediaScene.narration} 补充一句全新的旁白说明。`,
    };

    const audioAfter = await computeAudioHash(deck.meta, editedScene.narration);
    const assetAfter = await computeAssetHash(deck.meta, editedScene.assets![0]!);
    const contentAfter = computeSceneContentHashSync(deck.meta, editedScene);

    expect(audioAfter).not.toBe(audioBefore);
    expect(contentAfter).not.toBe(contentBefore);
    expect(assetAfter).toBe(assetBefore);
  });

  test("changing brandKit.imageStylePrefix changes ai-image hash only and preserves mermaid/local-upload hashes", async () => {
    const deck = createSampleDeckDraftIR();
    const aiAsset = {
      id: "hero_img",
      kind: "ai-image" as const,
      prompt: "Futuristic cloud server room",
      aspectRatio: "16:9" as const,
    };
    const mermaidAsset = {
      id: "arch",
      kind: "mermaid" as const,
      prompt: "flowchart LR\n A --> B",
    };
    const localAsset = {
      id: "shot",
      kind: "local-upload" as const,
      prompt: "",
      uploadId: "upl_123",
    };

    const metaWithStyle = {
      ...deck.meta,
      brandKit: { imageStylePrefix: "isometric 3D glassmorphism, neon cyan" },
    };

    expect(await computeAssetHash(metaWithStyle, aiAsset)).not.toBe(
      await computeAssetHash(deck.meta, aiAsset),
    );
    expect(await computeAssetHash(metaWithStyle, mermaidAsset)).toBe(
      await computeAssetHash(deck.meta, mermaidAsset),
    );
    expect(await computeAssetHash(metaWithStyle, localAsset)).toBe(
      await computeAssetHash(deck.meta, localAsset),
    );
  });

  test("scene-level voice, speechRate, and voiceInstructions bust audioHash, segmentHash, and contentHash", async () => {
    const deck = createSampleDeckDraftIR();
    const baseScene = deck.scenes[0]!;
    const segText = "欢迎观看本期内容";

    const audioBase = await computeAudioHash(deck.meta, baseScene.narration, undefined, baseScene);
    const segBase = await computeSegmentHash(deck.meta, segText, undefined, baseScene);
    const contentBase = computeSceneContentHashSync(deck.meta, baseScene);

    const withInstructions = { ...baseScene, voiceInstructions: ["悬念低沉", "放慢节奏"] };
    expect(await computeAudioHash(deck.meta, withInstructions.narration, undefined, withInstructions)).not.toBe(audioBase);
    expect(await computeSegmentHash(deck.meta, segText, undefined, withInstructions)).not.toBe(segBase);
    expect(computeSceneContentHashSync(deck.meta, withInstructions)).not.toBe(contentBase);

    const withRate = { ...baseScene, speechRate: 1.2 };
    expect(await computeAudioHash(deck.meta, withRate.narration, undefined, withRate)).not.toBe(audioBase);
    expect(await computeSegmentHash(deck.meta, segText, undefined, withRate)).not.toBe(segBase);
    expect(computeSceneContentHashSync(deck.meta, withRate)).not.toBe(contentBase);

    const withVoice = { ...baseScene, voice: "other_voice_id" };
    expect(await computeAudioHash(deck.meta, withVoice.narration, undefined, withVoice)).not.toBe(audioBase);
    expect(await computeSegmentHash(deck.meta, segText, undefined, withVoice)).not.toBe(segBase);
    expect(computeSceneContentHashSync(deck.meta, withVoice)).not.toBe(contentBase);
  });
});

describe("mockHydrate mixed real + mock state", () => {
  test("reuses matching cachedRealScenes and falls back to mock on edited scene", () => {
    const deck = createSampleDeckDraftIR();
    const initial = mockHydrate(deck);
    expect(initial.meta.isMock).toBe(true);

    // Promote scene 0 to a simulated real hydrated scene
    const realScene0 = {
      ...initial.scenes[0]!,
      hydrationState: "real" as const,
      audio: {
        ...initial.scenes[0]!.audio,
        url: "/api/media/projects/demo/audio/s1.wav",
        alignmentSource: "tts-native" as const,
      },
    };

    const mixed = mockHydrate(deck, { [realScene0.id]: realScene0 });
    expect(mixed.scenes[0]!.hydrationState).toBe("real");
    expect(mixed.scenes[0]!.audio.url).toBe("/api/media/projects/demo/audio/s1.wav");
    expect(mixed.scenes[1]!.hydrationState).toBe("mock");
    expect(mixed.meta.isMock).toBe(true);

    // If every scene is real, meta.isMock becomes false
    const allRealCache = Object.fromEntries(
      initial.scenes.map((s) => [s.id, { ...s, hydrationState: "real" as const }]),
    );
    const allReal = mockHydrate(deck, allRealCache);
    expect(allReal.meta.isMock).toBe(false);

    // Modifying scene 0 invalidates only scene 0's cached real entry
    const editedDeck = {
      ...deck,
      scenes: deck.scenes.map((s, idx) =>
        idx === 0 ? { ...s, narration: `${s.narration} 新增改动内容。` } : s,
      ),
    };
    const afterEdit = mockHydrate(editedDeck, allRealCache);
    expect(afterEdit.scenes[0]!.hydrationState).toBe("mock");
    expect(afterEdit.scenes[1]!.hydrationState).toBe("real");
    expect(afterEdit.meta.isMock).toBe(true);
  });

  test("maps chart [show:id] and [mark:id] anchors to FinalScene.cues with accurate order and styles", () => {
    const chartScene = createDefaultScene("chart", "s_chart");
    const deck = {
      schemaVersion: "1.0" as const,
      meta: createDefaultMeta({ title: "Chart Cue Test" }),
      scenes: [chartScene],
    };

    const finalIR = mockHydrate(deck);
    expect(finalIR.scenes).toHaveLength(1);
    const hydratedChart = finalIR.scenes[0]!;
    expect(hydratedChart.type).toBe("chart");

    const showTargets = hydratedChart.cues
      .filter((c) => c.action === "show")
      .map((c) => c.targetId);
    expect(showTargets).toContain("ser_before");
    expect(showTargets).toContain("ser_after");
    expect(showTargets).toContain("d_asset");
    expect(showTargets).toContain("ins_speedup");

    const markCues = hydratedChart.cues.filter((c) => c.action === "mark");
    expect(markCues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "mark",
          targetId: "d_asset_mark",
          style: "highlight",
        }),
        expect.objectContaining({
          action: "mark",
          targetId: "ins_speedup_mark",
          style: "zoom",
        }),
      ]),
    );

    // Verify monotonic non-decreasing cue frames inside scene bounds
    for (let i = 1; i < hydratedChart.cues.length; i++) {
      expect(hydratedChart.cues[i]!.frame).toBeGreaterThanOrEqual(
        hydratedChart.cues[i - 1]!.frame,
      );
    }
  });
});

describe("regionZoom deterministic camera math", () => {
  test("clamps max scale <= 3.2, keeps viewport inside image bounds, and pans smoothly across points", () => {
    const cornerTarget = computeRegionZoomTarget({
      x: 0,
      y: 0,
      width: 0.12,
      height: 0.12,
    });
    expect(cornerTarget.scale).toBe(3.2);
    const maxOffset = 0.5 - 0.5 / cornerTarget.scale;
    expect(Math.abs(cornerTarget.dx)).toBeLessThanOrEqual(maxOffset + 1e-6);
    expect(Math.abs(cornerTarget.dy)).toBeLessThanOrEqual(maxOffset + 1e-6);

    const points = [
      {
        id: "pt_1",
        text: "左上区域",
        regionZoom: { x: 0.05, y: 0.05, width: 0.3, height: 0.3, durationFrames: 45 },
      },
      {
        id: "pt_2",
        text: "右下区域",
        regionZoom: { x: 0.65, y: 0.6, width: 0.3, height: 0.3 },
      },
    ];
    const cues = [
      { frame: 20, action: "show" as const, targetId: "pt_1" },
      { frame: 90, action: "show" as const, targetId: "pt_2" },
    ];

    // Before first cue: overview
    expect(computeRegionZoomCameraState(10, 30, points, cues)).toEqual({
      scale: 1,
      dx: 0,
      dy: 0,
    });

    // After first cue: zoomed into pt_1 (positive dx/dy shifts left/top toward center)
    const camAt50 = computeRegionZoomCameraState(50, 30, points, cues);
    expect(camAt50.scale).toBeGreaterThan(2.5);
    expect(camAt50.dx).toBeGreaterThan(0.15);
    expect(camAt50.dy).toBeGreaterThan(0.15);

    // After durationFrames (20 + 45 = 65), before pt_2 (90): easing back toward overview
    const camAt85 = computeRegionZoomCameraState(85, 30, points, cues);
    expect(camAt85.scale).toBeLessThan(camAt50.scale);

    // After second cue (90): panned & zoomed into pt_2 (negative dx/dy)
    const camAt130 = computeRegionZoomCameraState(130, 30, points, cues);
    expect(camAt130.scale).toBeGreaterThan(2.5);
    expect(camAt130.dx).toBeLessThan(-0.15);
    expect(camAt130.dy).toBeLessThan(-0.15);
  });
});

describe("mockHydrate localPreviewMap resolution", () => {
  test("resolves local-upload assets and brandKit logo while keeping ai-image as mock", () => {
    const coverScene = createDefaultScene("cover", "s1_cover");
    const mediaPathScene = createDefaultScene("media", "s2_media_path");
    if (mediaPathScene.type === "media") {
      mediaPathScene.assets = [
        {
          id: "fig_path",
          kind: "local-upload",
          path: "./assets/capital_h1.png",
          fit: "contain",
          prompt: "",
        },
      ];
      mediaPathScene.content.assetId = "fig_path";
    }
    const mediaAiScene = createDefaultScene("media", "s3_media_ai");

    const deck = {
      schemaVersion: "1.0" as const,
      meta: {
        ...createDefaultMeta({ title: "Local Preview Deck" }),
        brandKit: {
          logoPath: "assets/logo.png",
        },
      },
      scenes: [coverScene, mediaPathScene, mediaAiScene],
    };

    const hydrated = mockHydrate(deck, undefined, {
      assets: {
        "path:assets/capital_h1.png": {
          status: "ready",
          url: "/api/media/projects/demo/assets/capital_h1.png",
          width: 2520,
          height: 1890,
          mediaType: "image",
        },
      },
      brandKitLogos: {
        "path:assets/logo.png": "/api/media/projects/demo/assets/logo.png",
      },
    });

    expect(hydrated.meta.brandKit?.logoUrl).toBe(
      "/api/media/projects/demo/assets/logo.png",
    );
    expect(hydrated.scenes[1]!.hydrationState).toBe("mock");
    expect(hydrated.scenes[1]!.resolvedAssets.fig_path).toMatchObject({
      id: "fig_path",
      kind: "local-upload",
      status: "ready",
      url: "/api/media/projects/demo/assets/capital_h1.png",
      width: 2520,
      height: 1890,
      mediaType: "image",
    });

    // AI image scenes stay mock until hydrated
    const aiAssetId =
      mediaAiScene.type === "media" ? mediaAiScene.content.assetId : "";
    expect(hydrated.scenes[2]!.resolvedAssets[aiAssetId]?.status).toBe("mock");
    expect(hydrated.scenes[2]!.resolvedAssets[aiAssetId]?.url).toBeNull();
  });
});

describe("estimateSegmentTiming calibration", () => {
  test("weights pause punctuation lightly, ignores quote/bracket punctuation, and scales inversely with speechRate", () => {
    const plain = "今天我们来介绍演动引擎的核心架构设计原理与实践经验分享给大家听一听"; // 32 CJK chars
    const withQuotes = "《今天》我们来介绍“演动引擎”的（核心架构）设计原理与实践经验分享给大家听一听";
    const segPlain = estimateSegmentTiming(plain, 0, 0, 1.0);
    const segQuoted = estimateSegmentTiming(withQuotes, 0, 0, 1.0);

    // Non-pause quote/bracket punctuation should not inflate duration
    expect(segQuoted.durationMs).toBe(segPlain.durationMs);

    // 100 CJK chars + 10 pause marks at 1.0x -> ~20.9s (vs ~26.2s under old 4.2 char/s uniform rule)
    const sample100 = "这是一段用于测试中文语速与标点权重校准的示例旁白文本内容，".repeat(3) + "我们一起来看具体结果，非常清晰！";
    const est1x = estimateSegmentTiming(sample100, 0, 0, 1.0);
    const estFast = estimateSegmentTiming(sample100, 0, 0, 1.25);

    expect(est1x.durationMs).toBeGreaterThan(18_000);
    expect(est1x.durationMs).toBeLessThan(23_500);
    expect(estFast.durationMs).toBeLessThan(est1x.durationMs);
    expect(Math.abs(estFast.durationMs / est1x.durationMs - 1 / 1.25)).toBeLessThan(0.02);
  });

  test("mockHydrate applies scene.speechRate override and propagates emphasis/table highlight sfx into VisualCue", () => {
    const deck = createSampleDeckDraftIR();
    const slowScene = createDefaultScene("metrics", "s_slow_sfx");
    if (slowScene.type === "metrics") {
      slowScene.speechRate = 0.8;
      slowScene.content.cards[0]!.emphasis = {
        id: "emp_impact",
        mark: "zoom",
        sfx: "impact",
      };
      slowScene.narration = "核心指标出现剧烈波动，[mark:emp_impact]跌幅超过四成。";
    }
    const fastScene = structuredClone(slowScene);
    fastScene.id = "s_fast_sfx";
    fastScene.speechRate = 1.25;

    const hydratedSlow = mockHydrate({ ...deck, scenes: [slowScene] });
    const hydratedFast = mockHydrate({ ...deck, scenes: [fastScene] });
    expect(hydratedSlow.scenes[0]!.audio.durationMs).toBeGreaterThan(
      hydratedFast.scenes[0]!.audio.durationMs,
    );
    expect(hydratedSlow.scenes[0]!.cues[0]?.sfx).toBe("impact");

    const tableScene = createDefaultScene("table", "s_table_sfx");
    if (tableScene.type === "table") {
      tableScene.content.highlights[0]!.sfx = "impact";
      tableScene.narration = `重点看这一行数据，[mark:${tableScene.content.highlights[0]!.id}]明显偏低。`;
    }
    const hydratedTable = mockHydrate({ ...deck, scenes: [tableScene] });
    expect(hydratedTable.scenes[0]!.cues[0]?.sfx).toBe("impact");
  });

  test("multi-speaker narration propagates speakerId/speakerName to captions, SRT, and isolates hashes", async () => {
    const deck = createSampleDeckDraftIR({
      title: "Podcast Sync",
      voices: {
        host: { voice: "voice_a", name: "主理人", speechRate: 0.9 },
        guest: { voice: "voice_b", name: "搭档", speechRate: 1.2 },
      },
    });
    const dialogueScene = createDefaultScene("statement", "s_podcast");
    dialogueScene.narration =
      "[say:host]我们先看核心结论。[say:guest]背后原因究竟是什么？";

    const hydrated = mockHydrate({ ...deck, scenes: [dialogueScene] });
    const caps = hydrated.scenes[0]!.audio.captions;
    expect(caps.some((c) => c.speakerId === "host" && c.speakerName === "主理人")).toBe(true);
    expect(caps.some((c) => c.speakerId === "guest" && c.speakerName === "搭档")).toBe(true);

    const { generateSRT } = await import("../../src/shared/narration/srt");
    const srt = generateSRT(hydrated);
    expect(srt).toContain("主理人：");
    expect(srt).toContain("搭档：");

    // Changing speaker voice invalidates dialogue audioHash & contentHash, NOT single-speaker scene
    const singleScene = deck.scenes[0]!;
    const hSingleBefore = computeSceneContentHashSync(deck.meta, singleScene);
    const hPodBefore = await computeAudioHash(deck.meta, dialogueScene.narration);

    const changedMeta = {
      ...deck.meta,
      voices: {
        ...deck.meta.voices,
        guest: { voice: "voice_b_new", name: "搭档", speechRate: 1.2 },
      },
    };
    expect(computeSceneContentHashSync(changedMeta, singleScene)).toBe(hSingleBefore);
    expect(await computeAudioHash(changedMeta, dialogueScene.narration)).not.toBe(hPodBefore);
  });
});
