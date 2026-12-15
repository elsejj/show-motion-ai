import React from "react";
import { Composition, type CalculateMetadataFunction } from "remotion";
import { mockHydrate } from "../shared/hydration/mock-hydrator";
import { createSampleDeckDraftIR } from "../shared/ir/defaults";
import { THUMBNAIL_DIMENSIONS } from "../shared/ir/publish";
import {
  DeckComposition,
  type DeckCompositionProps,
} from "./DeckComposition";
import {
  ThumbnailComposition,
  type ThumbnailCompositionProps,
} from "./ThumbnailComposition";

const defaultDeckProps: DeckCompositionProps = {
  ir: mockHydrate(createSampleDeckDraftIR()),
  previewShowCaptions: false,
};

const defaultThumbnailProps: ThumbnailCompositionProps = {
  config: {
    title: "AI 自动化视频生成系统",
    highlightText: "声明式音画同步管线",
    badge: "KEYNOTE",
    theme: "tech-dark",
    style: "bold-contrast",
    aspectRatio: "16:9",
  },
  width: THUMBNAIL_DIMENSIONS["16:9"].width,
  height: THUMBNAIL_DIMENSIONS["16:9"].height,
};

const calculateDeckMetadata: CalculateMetadataFunction<DeckCompositionProps> = ({
  props,
}) => {
  const { meta } = props.ir;
  return {
    durationInFrames: Math.max(1, meta.totalDurationInFrames),
    fps: meta.fps,
    width: meta.width,
    height: meta.height,
  };
};

const calculateThumbnailMetadata: CalculateMetadataFunction<ThumbnailCompositionProps> = ({
  props,
}) => {
  return {
    durationInFrames: 1,
    fps: 30,
    width: Math.max(320, props.width),
    height: Math.max(320, props.height),
  };
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="DeckVideo"
        component={DeckComposition}
        durationInFrames={defaultDeckProps.ir.meta.totalDurationInFrames}
        fps={defaultDeckProps.ir.meta.fps}
        width={defaultDeckProps.ir.meta.width}
        height={defaultDeckProps.ir.meta.height}
        defaultProps={defaultDeckProps}
        calculateMetadata={calculateDeckMetadata}
      />
      <Composition
        id="ThumbnailCard"
        component={ThumbnailComposition}
        durationInFrames={1}
        fps={30}
        width={defaultThumbnailProps.width}
        height={defaultThumbnailProps.height}
        defaultProps={defaultThumbnailProps}
        calculateMetadata={calculateThumbnailMetadata}
      />
    </>
  );
};
