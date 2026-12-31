import { describe, expect, test } from "bun:test";
import {
  buildSnapshotPptxBuffer,
  buildTimingXml,
  buildTransitionXml,
  computePptxSlideDimensionsIn,
  extractMatchingShapeIds,
  injectPresentationSections,
  injectSlideTransitionAndTiming,
} from "../../src/server/services/pptx";
import { buildSyntheticCuesForBeat } from "../../src/server/services/render-service";
import { createSolidPng } from "../../src/server/utils/image-probe";
import { parseZipEntries } from "../../src/server/utils/zip";
import { planDeckBeats } from "../../src/shared/export";
import type { DraftIR } from "../../src/shared/ir/types";

function makeSampleDraft(width = 1920, height = 1080): DraftIR {
  return {
    schemaVersion: "1.0",
    meta: {
      title: "M2 快照 PPTX 测试",
      theme: "tech-dark",
      fps: 30,
      width,
      height,
      language: "zh",
      voice: "multi_male_taocheng_v3_uranus_bigtts",
      burnCaptions: false,
    },
    scenes: [
      {
        id: "s1_cover",
        type: "cover",
        transition: "fade",
        content: { title: "封面标题", badgeId: "b1" },
        narration: "欢迎参加会议，[show:b1]今天做分享。",
      },
      {
        id: "s2_compare",
        chapter: "核心对比",
        type: "compare",
        transition: "slide-left",
        content: {
          title: "方案对比",
          slots: {
            left: { id: "cl", title: "现状", items: [{ id: "li1", text: "慢" }] },
            right: { id: "cr", title: "新方案", items: [{ id: "ri1", text: "快" }] },
          },
        },
        narration: "[show:cl]现状较慢，[show:cr]新方案非常快。",
      },
      {
        id: "s3_table",
        chapter: "核心对比",
        type: "table",
        transition: "iris",
        content: {
          title: "指标对比表",
          columns: [
            { id: "c1", label: "指标" },
            { id: "c2", label: "数值" },
          ],
          rows: [
            { id: "r1", cells: ["耗时", "2s"] },
            { id: "r2", cells: ["还原度", "100%"] },
          ],
          highlights: [
            { id: "h1", scope: "row", rowId: "r1", label: "速度亮点" },
            { id: "h2", scope: "cell", rowId: "r2", colId: "c2", label: "完全还原" },
          ],
        },
        narration:
          "[show:c1]看指标[show:c2]和数值，[show:r1]耗时两秒，[show:r2]还原度百分百。[mark:h1]速度很快，[mark:h2]画面无损。",
      },
    ],
  };
}

function makeFakeRendered(draft: DraftIR, plans: ReturnType<typeof planDeckBeats>) {
  const palette: Array<[number, number, number, number]> = [
    [15, 23, 42, 255],
    [37, 99, 235, 255],
    [5, 150, 105, 255],
    [194, 65, 12, 255],
  ];
  return plans.map((plan, sIdx) => ({
    sceneId: plan.sceneId,
    sceneIndex: sIdx,
    beats: plan.beats.map((b, bIdx) => ({
      beatIndex: b.beatIndex,
      pngBytes: createSolidPng(16, 9, palette[(sIdx + bIdx) % palette.length]!),
      width: draft.meta.width,
      height: draft.meta.height,
    })),
  }));
}

describe("OOXML post-process helpers", () => {
  test("maps all 7 transition types cleanly", () => {
    expect(buildTransitionXml("none")).toBe("");
    expect(buildTransitionXml("fade")).toContain("<p:fade/>");
    expect(buildTransitionXml("slide-left")).toContain('<p:push dir="l"/>');
    expect(buildTransitionXml("slide-up")).toContain('<p:push dir="u"/>');
    expect(buildTransitionXml("wipe")).toContain('<p:wipe dir="l"/>');
    expect(buildTransitionXml("iris")).toContain("<p:circle/>");
    expect(buildTransitionXml("clock-wipe")).toContain('<p:wheel spokes="1"/>');
  });

  test("extracts matching shape IDs from open and self-closing cNvPr tags", () => {
    const xml =
      `<p:cNvPr id="1" name=""/>` +
      `<p:cNvPr id="2" name="sm:beat:0" descr="sm:beat:0">` +
      `<p:cNvPr id="5" name="other" descr="sm:beat:1"/>`;
    expect(extractMatchingShapeIds(xml, ["sm:beat:0"])).toEqual(["2"]);
    expect(extractMatchingShapeIds(xml, ["sm:beat:1"])).toEqual(["5"]);
    expect(extractMatchingShapeIds(xml, ["sm:beat:"])).toEqual(["2", "5"]);
  });

  test("builds monotonic timing cTn IDs and injects transition before timing before extLst", () => {
    const timing = buildTimingXml([["2"], ["3", "4"]]);
    const ids = [...timing.matchAll(/<p:cTn id="(\d+)"/g)].map((m) =>
      Number(m[1]),
    );
    expect(ids.length).toBeGreaterThan(4);
    expect(new Set(ids).size).toBe(ids.length); // strictly unique IDs
    expect(timing).toContain('<p:bldP spid="2" grpId="0"/>');
    expect(timing).toContain('<p:bldP spid="3" grpId="0"/>');
    expect(timing).toContain('<p:bldP spid="4" grpId="0"/>');

    const base = `<p:sld><p:cSld/><p:extLst/></p:sld>`;
    const out = injectSlideTransitionAndTiming(
      base,
      buildTransitionXml("fade"),
      timing,
    );
    expect(out.indexOf("<p:transition")).toBeLessThan(out.indexOf("<p:timing"));
    expect(out.indexOf("<p:timing")).toBeLessThan(out.indexOf("<p:extLst"));
  });

  test("injects PowerPoint sections with escaped names merging adjacent chapters", () => {
    const presXml =
      `<p:presentation>` +
      `<p:sldIdLst><p:sldId id="256"/><p:sldId id="257"/><p:sldId id="258"/></p:sldIdLst>` +
      `</p:presentation>`;
    const out = injectPresentationSections(
      presXml,
      [undefined, 'A & B "Test"', 'A & B "Test"'],
      "开场",
    );
    expect(out).toContain("<p14:sectionLst");
    expect(out).toContain('name="开场"');
    expect(out).toContain('name="A &amp; B &quot;Test&quot;"');
    const secCount = (out.match(/<p14:section /g) ?? []).length;
    expect(secCount).toBe(2);
  });

  test("buildSyntheticCuesForBeat hides future elements and activates latest marks", () => {
    const draft = makeSampleDraft();
    const compare = draft.scenes[1]!;
    const plan = planDeckBeats(draft, "progressive")[1]!;

    const b0Cues = buildSyntheticCuesForBeat(compare, plan.beats[0]!, 9999);
    const leftCue = b0Cues.find((c) => c.targetId === "cl");
    const rightCue = b0Cues.find((c) => c.targetId === "cr");
    expect(leftCue?.frame).toBe(0);
    expect(rightCue?.frame).toBe(9999);
  });
});

describe("buildSnapshotPptxBuffer", () => {
  test("final mode builds 3 slides with transitions, sections, speaker notes, and no timing", async () => {
    const draft = makeSampleDraft();
    const plans = planDeckBeats(draft, "final");
    const rendered = makeFakeRendered(draft, plans);

    const res = await buildSnapshotPptxBuffer({
      ir: draft,
      plans,
      renderedScenes: rendered,
      includeNotes: true,
    });

    expect(res.slideCount).toBe(3);
    expect(res.totalBeats).toBe(3);

    const entries = parseZipEntries(res.pptxBytes);
    const byPath = new Map(entries.map((e) => [e.path, new TextDecoder().decode(e.bytes)]));

    expect(byPath.has("ppt/slides/slide1.xml")).toBe(true);
    expect(byPath.has("ppt/slides/slide2.xml")).toBe(true);
    expect(byPath.has("ppt/slides/slide3.xml")).toBe(true);
    expect(byPath.has("ppt/slides/slide4.xml")).toBe(false);

    expect(byPath.get("ppt/slides/slide2.xml")).toContain('<p:push dir="l"/>');
    expect(byPath.get("ppt/slides/slide2.xml")).not.toContain("<p:timing>");
    expect(byPath.get("ppt/slides/slide3.xml")).toContain("<p:circle/>");
    expect(byPath.get("ppt/presentation.xml")).toContain("<p14:sectionLst");
    expect(byPath.get("ppt/notesSlides/notesSlide2.xml")).toContain("新方案非常快");
  });

  test("progressive mode keeps strictly 1 slide per scene with valid spId click animations", async () => {
    const draft = makeSampleDraft();
    const plans = planDeckBeats(draft, "progressive");
    const rendered = makeFakeRendered(draft, plans);

    const res = await buildSnapshotPptxBuffer({
      ir: draft,
      plans,
      renderedScenes: rendered,
      includeNotes: true,
      embedSearchableText: true,
    });

    expect(res.slideCount).toBe(3); // 1 scene = 1 slide!
    expect(res.totalBeats).toBe(6); // 1 + 2 + 3

    const entries = parseZipEntries(res.pptxBytes);
    const byPath = new Map(entries.map((e) => [e.path, new TextDecoder().decode(e.bytes)]));

    expect(byPath.has("ppt/slides/slide4.xml")).toBe(false);

    const slide2 = byPath.get("ppt/slides/slide2.xml")!;
    const slide3 = byPath.get("ppt/slides/slide3.xml")!;

    // slide2 has 1 click group (Beat 1)
    expect((slide2.match(/nodeType="clickEffect"/g) ?? []).length).toBe(1);
    // slide3 has 2 click groups (Beat 1 & Beat 2)
    expect((slide3.match(/nodeType="clickEffect"/g) ?? []).length).toBe(2);

    // Every animated spid exists as an actual cNvPr id on the slide
    for (const xml of [slide2, slide3]) {
      const validIds = new Set(
        [...xml.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]!),
      );
      const animatedIds = [...xml.matchAll(/<p:spTgt spid="(\d+)"\/>/g)].map(
        (m) => m[1]!,
      );
      expect(animatedIds.length).toBeGreaterThan(0);
      for (const spId of animatedIds) {
        expect(validIds.has(spId)).toBe(true);
      }
    }

    // Speaker notes contain beat cues
    const notes2 = byPath.get("ppt/notesSlides/notesSlide2.xml")!;
    expect(notes2).toContain("【初始视图");
    expect(notes2).toContain("【点击 1");

    // Searchable text layer preserves table values inside XML
    expect(slide3).toContain("还原度");
    expect(slide3).toContain("100%");
  });

  test("compatSplitSlides splits each beat into its own slide without timing", async () => {
    const draft = makeSampleDraft();
    const plans = planDeckBeats(draft, "progressive");
    const rendered = makeFakeRendered(draft, plans);

    const res = await buildSnapshotPptxBuffer({
      ir: draft,
      plans,
      renderedScenes: rendered,
      compatSplitSlides: true,
    });

    expect(res.slideCount).toBe(6);
    expect(res.totalBeats).toBe(6);

    const entries = parseZipEntries(res.pptxBytes);
    const byPath = new Map(entries.map((e) => [e.path, new TextDecoder().decode(e.bytes)]));
    expect(byPath.has("ppt/slides/slide6.xml")).toBe(true);
    expect(byPath.get("ppt/slides/slide2.xml")).not.toContain("<p:timing>");
  });

  test("portrait 1080x1920 produces taller-than-wide slide size", async () => {
    const dims = computePptxSlideDimensionsIn(1080, 1920);
    expect(dims.h).toBeGreaterThan(dims.w);

    const draft = makeSampleDraft(1080, 1920);
    const plans = planDeckBeats(draft, "final");
    const rendered = makeFakeRendered(draft, plans);
    const res = await buildSnapshotPptxBuffer({
      ir: draft,
      plans,
      renderedScenes: rendered,
    });
    const entries = parseZipEntries(res.pptxBytes);
    const presXml = new TextDecoder().decode(
      entries.find((e) => e.path === "ppt/presentation.xml")!.bytes,
    );
    const m = /<p:sldSz\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(presXml);
    expect(m).not.toBeNull();
    expect(Number(m![2])).toBeGreaterThan(Number(m![1]));
  });
});
