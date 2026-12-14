import { describe, expect, test } from "bun:test";
import {
  buildPlayerDeepLinkPath,
  formatLayoutWarningsHeader,
} from "../../src/server/routes/preview";
import {
  parsePreviewClipScope,
  PreviewArgumentError,
} from "../../src/server/services/render-service";
import {
  buildPlayerDeepLinkSearch,
  parsePlayerDeepLink,
} from "../../src/web/utils/player-deeplink";

describe("player deep-link URL helpers", () => {
  test("parses valid query parameters and ignores invalid ones", () => {
    const parsed = parsePlayerDeepLink(
      "?project=my-deck&scene=s2_media&mode=deck&captions=0&frame=42&autoplay=1&bare=true",
    );
    expect(parsed).toEqual({
      project: "my-deck",
      scene: "s2_media",
      mode: "deck",
      captions: false,
      frame: 42,
      autoplay: true,
      bare: true,
    });

    const fallback = parsePlayerDeepLink("?mode=invalid&frame=-5&captions=maybe");
    expect(fallback).toEqual({});
  });

  test("serializes deep link search string and server player path consistently", () => {
    const qs = buildPlayerDeepLinkSearch({
      project: "demo-1",
      scene: "s1_cover",
      mode: "scene",
      captions: true,
      frame: 12,
      autoplay: true,
      bare: true,
    });
    expect(qs).toBe(
      "?project=demo-1&scene=s1_cover&mode=scene&captions=1&frame=12&autoplay=1&bare=1",
    );

    expect(
      buildPlayerDeepLinkPath({
        projectSlug: "demo-1",
        sceneId: "s1_cover",
        mode: "scene",
        frame: 12,
      }),
    ).toBe("/?project=demo-1&scene=s1_cover&mode=scene&frame=12");
  });
});

describe("preview clipScope & ASCII-safe warning header helpers", () => {
  test("validates clipScope values strictly", () => {
    expect(parsePreviewClipScope(undefined)).toBe("scene");
    expect(parsePreviewClipScope("transition")).toBe("transition");
    expect(parsePreviewClipScope("transition:in")).toBe("transition:in");
    expect(parsePreviewClipScope("transition:out")).toBe("transition:out");
    expect(parsePreviewClipScope("cue:2")).toBe("cue:2");
    expect(() => parsePreviewClipScope("cue:-1")).toThrow(PreviewArgumentError);
    expect(() => parsePreviewClipScope("bogus")).toThrow(PreviewArgumentError);
  });

  test("formats ASCII-safe and bounded X-Layout-Warnings header", () => {
    const header = formatLayoutWarningsHeader(
      [
        {
          sceneId: "s2_media",
          sceneIndex: 1,
          kind: "vertical-overflow",
          textSnippet: "中文标题\n溢出测试",
          scrollWidth: 400,
          clientWidth: 400,
          scrollHeight: 280,
          clientHeight: 220,
        },
        {
          sceneId: "s3_table",
          sceneIndex: 2,
          kind: "text-clipped",
          textSnippet: "Another long row cell value",
          scrollWidth: 120,
          clientWidth: 100,
          scrollHeight: 60,
          clientHeight: 40,
        },
      ],
      90,
    );
    expect(/^[\x20-\x7e]+$/.test(header)).toBe(true);
    expect(header).toContain("s2_media:vertical-overflow");
    expect(header).toContain("(+60hpx)");
    expect(header).toContain("(+1 more)");
    expect(header.length).toBeLessThanOrEqual(110);
  });
});
