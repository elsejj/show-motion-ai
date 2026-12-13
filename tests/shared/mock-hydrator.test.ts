import { describe, expect, test } from "bun:test";
import {
  canonicalStringify,
  computeAssetHash,
  computeAudioHash,
  computeSceneContentHashSync,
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
