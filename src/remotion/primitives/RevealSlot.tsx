import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { VisualCue } from "../../shared/ir/types";

export interface RevealSlotProps {
  id?: string;
  cues: VisualCue[];
  children: React.ReactNode;
  style?: React.CSSProperties;
  yOffset?: number;
}

export const RevealSlot: React.FC<RevealSlotProps> = ({
  id,
  cues,
  children,
  style,
  yOffset = 18,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const matchingShowFrames = id
    ? cues
        .filter((cue) => cue.action === "show" && cue.targetId === id)
        .map((cue) => cue.frame)
    : [];

  // Unreferenced elements are visible from frame 0
  if (matchingShowFrames.length === 0) {
    return <div style={style}>{children}</div>;
  }

  const triggerFrame = Math.min(...matchingShowFrames);
  if (frame < triggerFrame) {
    return (
      <div
        style={{
          ...style,
          opacity: 0,
          transform: `translateY(${yOffset}px)`,
        }}
      >
        {children}
      </div>
    );
  }

  const progress = spring({
    frame: frame - triggerFrame,
    fps,
    config: { damping: 18, stiffness: 160 },
  });

  const opacity = interpolate(progress, [0, 1], [0, 1]);
  const translateY = interpolate(progress, [0, 1], [yOffset, 0]);

  return (
    <div
      style={{
        ...style,
        opacity,
        transform: `translateY(${translateY}px)`,
      }}
    >
      {children}
    </div>
  );
};
