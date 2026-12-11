import React from "react";
import { Composition, type CalculateMetadataFunction } from "remotion";
import { mockHydrate } from "../shared/hydration/mock-hydrator";
import { createSampleDeckDraftIR } from "../shared/ir/defaults";
import {
  DeckComposition,
  type DeckCompositionProps,
} from "./DeckComposition";

const defaultDeckProps: DeckCompositionProps = {
  ir: mockHydrate(createSampleDeckDraftIR()),
  previewShowCaptions: false,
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

export const RemotionRoot: React.FC = () => {
  return (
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
  );
};
