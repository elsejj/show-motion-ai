import React from "react";
import { evolvePath } from "@remotion/paths";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { EmphasisMark, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";

const UNDERLINE_PATH = "M 2 9 Q 50 2 100 8 T 198 6";
const CIRCLE_PATH =
  "M 18 12 C 62 2, 148 2, 184 14 C 204 24, 200 44, 178 52 C 135 62, 54 60, 18 48 C -2 38, 2 18, 24 10";

export function useMarkProgress(
  emphasis: EmphasisMark | undefined,
  cues: VisualCue[],
): number {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (!emphasis) return 0;

  const matchingFrames = cues
    .filter((cue) => cue.action === "mark" && cue.targetId === emphasis.id)
    .map((cue) => cue.frame);

  if (matchingFrames.length === 0) return 0;

  const triggerFrame = Math.min(...matchingFrames);
  if (frame < triggerFrame) return 0;

  return spring({
    frame: frame - triggerFrame,
    fps,
    config: { damping: 16, stiffness: 150 },
  });
}

export interface InlineEmphasisTextProps {
  text: string;
  emphasis?: EmphasisMark;
  cues: VisualCue[];
  theme: ThemeTokens;
}

export const InlineEmphasisText: React.FC<InlineEmphasisTextProps> = ({
  text,
  emphasis,
  cues,
  theme,
}) => {
  const progress = useMarkProgress(emphasis, cues);
  const target = emphasis?.targetText;

  if (!emphasis || !target || !text.includes(target)) {
    return <>{text}</>;
  }

  const idx = text.indexOf(target);
  const before = text.slice(0, idx);
  const after = text.slice(idx + target.length);

  if (emphasis.mark === "highlight") {
    return (
      <>
        {before}
        <span style={{ position: "relative", display: "inline" }}>
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              left: -3,
              right: -3,
              top: "8%",
              bottom: "4%",
              backgroundColor: theme.highlightFill,
              borderRadius: 4,
              transform: `scaleX(${progress})`,
              transformOrigin: "left center",
              zIndex: 0,
            }}
          />
          <span style={{ position: "relative", zIndex: 1 }}>{target}</span>
        </span>
        {after}
      </>
    );
  }

  if (emphasis.mark === "underline") {
    const evolved = evolvePath(progress, UNDERLINE_PATH);
    return (
      <>
        {before}
        <span style={{ position: "relative", display: "inline-block" }}>
          <span>{target}</span>
          {progress > 0 && (
            <svg
              data-emphasis-svg="underline"
              viewBox="0 0 200 14"
              preserveAspectRatio="none"
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: -6,
                width: "100%",
                height: 10,
                overflow: "visible",
                pointerEvents: "none",
              }}
            >
              <path
                d={UNDERLINE_PATH}
                fill="none"
                stroke={theme.strokeEmphasis}
                strokeWidth={3.5}
                strokeLinecap="round"
                strokeDasharray={evolved.strokeDasharray}
                strokeDashoffset={evolved.strokeDashoffset}
              />
            </svg>
          )}
        </span>
        {after}
      </>
    );
  }

  if (emphasis.mark === "circle") {
    const evolved = evolvePath(progress, CIRCLE_PATH);
    return (
      <>
        {before}
        <span style={{ position: "relative", display: "inline-block", padding: "0 4px" }}>
          <span>{target}</span>
          {progress > 0 && (
            <svg
              data-emphasis-svg="circle"
              viewBox="-6 -4 212 68"
              preserveAspectRatio="none"
              style={{
                position: "absolute",
                inset: "-6px -10px",
                width: "calc(100% + 20px)",
                height: "calc(100% + 12px)",
                overflow: "visible",
                pointerEvents: "none",
              }}
            >
              <path
                d={CIRCLE_PATH}
                fill="none"
                stroke={theme.strokeEmphasis}
                strokeWidth={3}
                strokeLinecap="round"
                strokeDasharray={evolved.strokeDasharray}
                strokeDashoffset={evolved.strokeDashoffset}
              />
            </svg>
          )}
        </span>
        {after}
      </>
    );
  }

  return (
    <>
      {before}
      <span
        style={{
          display: "inline-block",
          transform: progress > 0 ? `scale(${interpolate(progress, [0, 0.5, 1], [1, 1.06, 1.03])})` : undefined,
          color: progress > 0.15 ? theme.accentPrimary : undefined,
        }}
      >
        {target}
      </span>
      {after}
    </>
  );
};

export interface EmphasisWrapperProps {
  emphasis?: EmphasisMark;
  cues: VisualCue[];
  theme: ThemeTokens;
  children: React.ReactNode;
  style?: React.CSSProperties;
}

export const EmphasisWrapper: React.FC<EmphasisWrapperProps> = ({
  emphasis,
  cues,
  theme,
  children,
  style,
}) => {
  const progress = useMarkProgress(emphasis, cues);

  // When targetText is present, InlineEmphasisText handles inline substring emphasis
  if (!emphasis || emphasis.targetText) {
    return <div style={style}>{children}</div>;
  }

  if (emphasis.mark === "zoom") {
    const scale =
      progress > 0 ? interpolate(progress, [0, 0.5, 1], [1, 1.06, 1.03]) : 1;
    const glowAlpha = progress > 0 ? interpolate(progress, [0, 1], [0, 0.5]) : 0;
    return (
      <div
        style={{
          ...style,
          transform: `scale(${scale})`,
          boxShadow:
            glowAlpha > 0
              ? `0 0 0 2px ${theme.accentPrimary}, 0 12px 32px rgba(0, 0, 0, ${glowAlpha * 0.4})`
              : style?.boxShadow,
        }}
      >
        {children}
      </div>
    );
  }

  if (emphasis.mark === "highlight") {
    return (
      <div style={{ ...style, position: "relative" }}>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "inherit",
            backgroundColor: theme.highlightFill,
            transform: `scaleX(${progress})`,
            transformOrigin: "left center",
            pointerEvents: "none",
            zIndex: 0,
          }}
        />
        <div style={{ position: "relative", zIndex: 1 }}>{children}</div>
      </div>
    );
  }

  if (emphasis.mark === "underline") {
    const evolved = evolvePath(progress, UNDERLINE_PATH);
    return (
      <div style={{ ...style, position: "relative" }}>
        {children}
        {progress > 0 && (
          <svg
            viewBox="0 0 200 14"
            preserveAspectRatio="none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: -6,
              width: "100%",
              height: 10,
              overflow: "visible",
              pointerEvents: "none",
            }}
          >
            <path
              d={UNDERLINE_PATH}
              fill="none"
              stroke={theme.strokeEmphasis}
              strokeWidth={3.5}
              strokeLinecap="round"
              strokeDasharray={evolved.strokeDasharray}
              strokeDashoffset={evolved.strokeDashoffset}
            />
          </svg>
        )}
      </div>
    );
  }

  // circle
  const evolved = evolvePath(progress, CIRCLE_PATH);
  return (
    <div style={{ ...style, position: "relative" }}>
      {children}
      {progress > 0 && (
        <svg
          viewBox="-6 -4 212 68"
          preserveAspectRatio="none"
          style={{
            position: "absolute",
            inset: "-6px -8px",
            width: "calc(100% + 16px)",
            height: "calc(100% + 12px)",
            overflow: "visible",
            pointerEvents: "none",
          }}
        >
          <path
            d={CIRCLE_PATH}
            fill="none"
            stroke={theme.strokeEmphasis}
            strokeWidth={3}
            strokeLinecap="round"
            strokeDasharray={evolved.strokeDasharray}
            strokeDashoffset={evolved.strokeDashoffset}
          />
        </svg>
      )}
    </div>
  );
};
