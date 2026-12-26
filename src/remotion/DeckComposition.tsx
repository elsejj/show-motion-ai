import React, { useEffect, useRef } from "react";
import {
  TransitionSeries,
  linearTiming,
  type TransitionPresentation,
} from "@remotion/transitions";
import { clockWipe } from "@remotion/transitions/clock-wipe";
import { fade } from "@remotion/transitions/fade";
import { iris } from "@remotion/transitions/iris";
import { slide } from "@remotion/transitions/slide";
import { wipe } from "@remotion/transitions/wipe";
import {
  AbsoluteFill,
  Audio,
  Sequence,
  continueRender,
  delayRender,
} from "remotion";
import type { ChapterTrackState } from "../shared/hydration/chapters";
import { buildChapterTrackState } from "../shared/hydration/chapters";
import type {
  BrandKitConfig,
  FinalIR,
  FinalScene,
  TransitionType,
} from "../shared/ir/types";
import { getThemeTokens, type ThemeTokens } from "../shared/theme/tokens";
import { useRemotionFonts } from "./fonts";
import { CaptionOverlay } from "./primitives/CaptionOverlay";
import { SfxTrack } from "./primitives/SfxTrack";
import {
  CardsScene,
  ChartScene,
  CodeScene,
  CompareScene,
  CoverScene,
  MediaScene,
  MetricsScene,
  StatementScene,
  StepsScene,
  TableScene,
  TimelineScene,
} from "./scenes";

export type DeckCompositionProps = {
  ir: FinalIR;
  previewShowCaptions?: boolean;
  sceneIndexOverride?: number;
  totalScenesOverride?: number;
  reportLayoutOverflow?: boolean;
};

function mapPresentation(
  transition: TransitionType,
  width: number,
  height: number,
): TransitionPresentation<Record<string, unknown>> {
  switch (transition) {
    case "slide-left":
      return slide({ direction: "from-right" }) as unknown as TransitionPresentation<
        Record<string, unknown>
      >;
    case "slide-up":
      return slide({ direction: "from-bottom" }) as unknown as TransitionPresentation<
        Record<string, unknown>
      >;
    case "wipe":
      return wipe({ direction: "from-left" }) as unknown as TransitionPresentation<
        Record<string, unknown>
      >;
    case "iris":
      return iris({ width, height }) as unknown as TransitionPresentation<
        Record<string, unknown>
      >;
    case "clock-wipe":
      return clockWipe({ width, height }) as unknown as TransitionPresentation<
        Record<string, unknown>
      >;
    case "fade":
    default:
      return fade() as unknown as TransitionPresentation<Record<string, unknown>>;
  }
}

export const SceneRenderer: React.FC<{
  scene: FinalScene;
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
  brandKit?: BrandKitConfig;
  chapterTrack?: ChapterTrackState | null;
}> = ({
  scene,
  theme,
  width,
  height,
  burnCaptions,
  sceneIndex,
  totalScenes,
  deckTitle,
  brandKit,
  chapterTrack,
}) => {
  const chromeProps = {
    sceneIndex,
    totalScenes,
    deckTitle,
    brandKit,
    chapterTrack,
  };

  switch (scene.type) {
    case "cover":
      return (
        <CoverScene
          content={scene.content}
          assets={scene.assets}
          resolvedAssets={scene.resolvedAssets}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
    case "statement":
      return (
        <StatementScene
          content={scene.content}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
    case "steps":
      return (
        <StepsScene
          content={scene.content}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
    case "compare":
      return (
        <CompareScene
          content={scene.content}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
    case "code":
      return (
        <CodeScene
          content={scene.content}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
    case "metrics":
      return (
        <MetricsScene
          content={scene.content}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
    case "media":
      return (
        <MediaScene
          content={scene.content}
          assets={scene.assets}
          resolvedAssets={scene.resolvedAssets}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
    case "chart":
      return (
        <ChartScene
          content={scene.content}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
    case "table":
      return (
        <TableScene
          content={scene.content}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
    case "cards":
      return (
        <CardsScene
          content={scene.content}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
    case "timeline":
      return (
        <TimelineScene
          content={scene.content}
          cues={scene.cues}
          theme={theme}
          width={width}
          height={height}
          burnCaptions={burnCaptions}
          {...chromeProps}
        />
      );
  }
};

const getSceneAudioDurationInFrames = (
  scene: FinalScene,
  fps: number,
): number => {
  const remaining = Math.max(
    1,
    scene.durationInFrames - scene.audio.leadInFrames,
  );
  if (!(scene.audio.durationMs > 0)) {
    return remaining;
  }
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const audioFrames = Math.ceil((scene.audio.durationMs / 1000) * safeFps) + 2;
  return Math.max(1, Math.min(remaining, audioFrames));
};

export const DeckComposition: React.FC<DeckCompositionProps> = ({
  ir,
  previewShowCaptions = false,
  sceneIndexOverride,
  totalScenesOverride,
  reportLayoutOverflow = false,
}) => {
  useRemotionFonts();
  const theme = getThemeTokens(ir.meta.theme, ir.meta.brandKit);
  const showCaptions = ir.meta.burnCaptions || previewShowCaptions;
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!reportLayoutOverflow) return;
    const handle = delayRender("layout-overflow-inspection");
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (cancelled) return;
        try {
          const root = containerRef.current ?? document.body;
          const findings: Array<{
            kind: "text-clipped" | "horizontal-overflow" | "vertical-overflow";
            textSnippet: string;
            scrollWidth: number;
            clientWidth: number;
            scrollHeight: number;
            clientHeight: number;
          }> = [];
          const seen = new Set<string>();

          const checkEls = root.querySelectorAll(
            '[data-fit-text="true"], table th, table td, [data-scene-root="true"]',
          );
          checkEls.forEach((node) => {
            const el = node as HTMLElement;
            if (el.closest('[data-scene-decor="true"]')) return;
            const sw = Math.round(el.scrollWidth);
            const cw = Math.round(el.clientWidth);
            const sh = Math.round(el.scrollHeight);
            const ch = Math.round(el.clientHeight);
            if (cw <= 0 || ch <= 0) return;

            const isRoot = el.hasAttribute("data-scene-root");
            const hasInlineEmphasisSvg =
              !isRoot && Boolean(el.querySelector("[data-emphasis-svg]"));
            const hasCircleEmphasisSvg =
              !isRoot && Boolean(el.querySelector('[data-emphasis-svg="circle"]'));
            const hTol = (isRoot ? 4 : 2) + (hasCircleEmphasisSvg ? 10 : 0);
            let vTol = isRoot ? 4 : 2;
            if (!isRoot && el.hasAttribute("data-fit-text")) {
              const cs = window.getComputedStyle(el);
              const fontSize = parseFloat(cs.fontSize) || 16;
              const parsedLh = parseFloat(cs.lineHeight);
              const lineHeightPx = Number.isFinite(parsedLh) ? parsedLh : fontSize * 1.35;
              const lhRatio = lineHeightPx / fontSize;
              const glyphOverhangAllowance =
                lhRatio < 1.35
                  ? Math.min(
                      Math.ceil((1.45 - lhRatio) * fontSize) + 2,
                      Math.floor(lineHeightPx * 0.55),
                    )
                  : 0;
              vTol = Math.max(2, glyphOverhangAllowance) + (hasInlineEmphasisSvg ? 6 : 0);
            }

            const rawText = (el.textContent ?? "").trim().replace(/\s+/g, " ");
            const snippet = isRoot
              ? "(scene-root)"
              : rawText.slice(0, 40) || "(element)";

            if (sh > ch + vTol) {
              const kind = el.hasAttribute("data-fit-text")
                ? "text-clipped"
                : "vertical-overflow";
              const key = `${kind}:${snippet}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  kind,
                  textSnippet: snippet,
                  scrollWidth: sw,
                  clientWidth: cw,
                  scrollHeight: sh,
                  clientHeight: ch,
                });
              }
            } else if (sw > cw + hTol) {
              const key = `horizontal-overflow:${snippet}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  kind: "horizontal-overflow",
                  textSnippet: snippet,
                  scrollWidth: sw,
                  clientWidth: cw,
                  scrollHeight: sh,
                  clientHeight: ch,
                });
              }
            }
          });

          console.log(`__PPT2VID_OVERFLOW__:${JSON.stringify(findings)}`);
        } catch {
          console.log("__PPT2VID_OVERFLOW__:[]");
        } finally {
          continueRender(handle);
        }
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      continueRender(handle);
    };
  }, [reportLayoutOverflow]);

  return (
    <AbsoluteFill
      ref={containerRef}
      style={{
        backgroundColor: theme.bgCanvas,
        fontFamily: theme.fontBody,
      }}
    >
      <TransitionSeries>
        {ir.scenes.map((scene, index) => {
          const prevScene = index > 0 ? ir.scenes[index - 1] : undefined;
          const hasIncomingTransition = Boolean(
            prevScene &&
              prevScene.transition !== "none" &&
              prevScene.transitionDurationFrames > 0,
          );
          return (
            <React.Fragment key={scene.id}>
              <TransitionSeries.Sequence durationInFrames={scene.durationInFrames}>
                <SceneRenderer
                  scene={scene}
                  theme={theme}
                  width={ir.meta.width}
                  height={ir.meta.height}
                  burnCaptions={showCaptions}
                  sceneIndex={
                    sceneIndexOverride !== undefined
                      ? sceneIndexOverride + index
                      : index
                  }
                  totalScenes={totalScenesOverride ?? ir.scenes.length}
                  deckTitle={ir.meta.title}
                  brandKit={ir.meta.brandKit}
                  chapterTrack={buildChapterTrackState(
                    ir.scenes,
                    index,
                    ir.meta.showChapterBar,
                  )}
                />
                {scene.audio.url && (
                  <Sequence
                    from={scene.audio.leadInFrames}
                    durationInFrames={getSceneAudioDurationInFrames(
                      scene,
                      ir.meta.fps,
                    )}
                  >
                    <Audio src={scene.audio.url} />
                  </Sequence>
                )}
                <SfxTrack
                  scene={scene}
                  fps={ir.meta.fps}
                  sceneIndex={
                    sceneIndexOverride !== undefined
                      ? sceneIndexOverride + index
                      : index
                  }
                  hasIncomingTransition={hasIncomingTransition}
                  enabled={ir.meta.sfxEnabled ?? true}
                  volumeDb={ir.meta.sfxVolumeDb}
                />
                {showCaptions && (
                  <CaptionOverlay
                    captions={scene.audio.captions}
                    voices={ir.meta.voices}
                    theme={theme}
                    width={ir.meta.width}
                    height={ir.meta.height}
                  />
                )}
              </TransitionSeries.Sequence>
              {index < ir.scenes.length - 1 &&
                scene.transition !== "none" &&
                scene.transitionDurationFrames > 0 && (
                  <TransitionSeries.Transition
                    presentation={mapPresentation(
                      scene.transition,
                      ir.meta.width,
                      ir.meta.height,
                    )}
                    timing={linearTiming({
                      durationInFrames: scene.transitionDurationFrames,
                    })}
                  />
                )}
            </React.Fragment>
          );
        })}
      </TransitionSeries>
    </AbsoluteFill>
  );
};
