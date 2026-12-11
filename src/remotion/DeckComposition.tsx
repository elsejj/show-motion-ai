import React from "react";
import {
  TransitionSeries,
  linearTiming,
  type TransitionPresentation,
} from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { slide } from "@remotion/transitions/slide";
import { wipe } from "@remotion/transitions/wipe";
import { AbsoluteFill, Audio, Sequence } from "remotion";
import type {
  FinalIR,
  FinalScene,
  TransitionType,
} from "../shared/ir/types";
import { getThemeTokens, type ThemeTokens } from "../shared/theme/tokens";
import { useRemotionFonts } from "./fonts";
import { CaptionOverlay } from "./primitives/CaptionOverlay";
import {
  CodeScene,
  CompareScene,
  CoverScene,
  MediaScene,
  MetricsScene,
  StatementScene,
  StepsScene,
} from "./scenes";

export type DeckCompositionProps = {
  ir: FinalIR;
  previewShowCaptions?: boolean;
};

function mapPresentation(
  transition: TransitionType,
): TransitionPresentation<Record<string, unknown>> {
  switch (transition) {
    case "slide-left":
      return slide({ direction: "from-right" }) as unknown as TransitionPresentation<
        Record<string, unknown>
      >;
    case "wipe":
      return wipe({ direction: "from-left" }) as unknown as TransitionPresentation<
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
}> = ({
  scene,
  theme,
  width,
  height,
  burnCaptions,
  sceneIndex,
  totalScenes,
  deckTitle,
}) => {
  const chromeProps = {
    sceneIndex,
    totalScenes,
    deckTitle,
  };

  switch (scene.type) {
    case "cover":
      return (
        <CoverScene
          content={scene.content}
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
  }
};

export const DeckComposition: React.FC<DeckCompositionProps> = ({
  ir,
  previewShowCaptions = false,
}) => {
  useRemotionFonts();
  const theme = getThemeTokens(ir.meta.theme);
  const showCaptions = ir.meta.burnCaptions || previewShowCaptions;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.bgCanvas,
        fontFamily: theme.fontBody,
      }}
    >
      <TransitionSeries>
        {ir.scenes.map((scene, index) => (
          <React.Fragment key={scene.id}>
            <TransitionSeries.Sequence durationInFrames={scene.durationInFrames}>
              <SceneRenderer
                scene={scene}
                theme={theme}
                width={ir.meta.width}
                height={ir.meta.height}
                burnCaptions={showCaptions}
                sceneIndex={index}
                totalScenes={ir.scenes.length}
                deckTitle={ir.meta.title}
              />
              {scene.audio.url && (
                <Sequence from={scene.audio.leadInFrames}>
                  <Audio src={scene.audio.url} />
                </Sequence>
              )}
              {showCaptions && (
                <CaptionOverlay
                  captions={scene.audio.captions}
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
                  presentation={mapPresentation(scene.transition)}
                  timing={linearTiming({
                    durationInFrames: scene.transitionDurationFrames,
                  })}
                />
              )}
          </React.Fragment>
        ))}
      </TransitionSeries>
    </AbsoluteFill>
  );
};
