import React from "react";
import { AbsoluteFill } from "remotion";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { FitText } from "../primitives/FitText";

export interface SceneContainerProps {
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
  children: React.ReactNode;
}

export const SceneContainer: React.FC<SceneContainerProps> = ({
  theme,
  width,
  height,
  burnCaptions,
  children,
}) => {
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;
  const padX = Math.round((isPortrait ? 56 : 88) * scale);
  const padTop = Math.round((isPortrait ? 72 : 64) * scale);
  const padBottom = Math.round((burnCaptions ? 140 : 72) * scale);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.bgCanvas,
        color: theme.textPrimary,
        fontFamily: theme.fontBody,
        paddingLeft: padX,
        paddingRight: padX,
        paddingTop: padTop,
        paddingBottom: padBottom,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      {/* Subtle ambient accent glow in corner */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          top: -Math.round(240 * scale),
          right: -Math.round(180 * scale),
          width: Math.round(680 * scale),
          height: Math.round(680 * scale),
          borderRadius: "50%",
          background: `radial-gradient(circle, ${theme.highlightFill} 0%, transparent 70%)`,
          opacity: 0.45,
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "relative",
          zIndex: 1,
          flex: 1,
          display: "flex",
          flexDirection: "column",
          minHeight: 0,
        }}
      >
        {children}
      </div>
    </AbsoluteFill>
  );
};

export interface SceneHeaderProps {
  title: string;
  theme: ThemeTokens;
  scale: number;
  isPortrait: boolean;
  eyebrow?: string;
}

export const SceneHeader: React.FC<SceneHeaderProps> = ({
  title,
  theme,
  scale,
  isPortrait,
  eyebrow,
}) => {
  return (
    <div style={{ marginBottom: Math.round((isPortrait ? 32 : 36) * scale) }}>
      {eyebrow && (
        <div
          style={{
            fontSize: Math.round(20 * scale),
            fontWeight: 700,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            color: theme.accentPrimary,
            marginBottom: Math.round(10 * scale),
          }}
        >
          {eyebrow}
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: Math.round(18 * scale) }}>
        <div
          style={{
            width: Math.round(8 * scale),
            height: Math.round(44 * scale),
            borderRadius: Math.round(4 * scale),
            backgroundColor: theme.accentPrimary,
            flexShrink: 0,
          }}
        />
        <FitText
          text={title}
          baseFontSize={Math.round((isPortrait ? 52 : 54) * scale)}
          maxWeightedLength={20}
          maxLines={2}
          lineHeight={1.2}
          fontWeight={800}
          fontFamily={theme.fontDisplay}
          color={theme.textPrimary}
        />
      </div>
    </div>
  );
};
