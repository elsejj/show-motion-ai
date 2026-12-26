import React from "react";
import { useCurrentFrame } from "remotion";
import type { CaptionSegment, ProjectMeta } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";

export interface CaptionOverlayProps {
  captions: CaptionSegment[];
  voices?: ProjectMeta["voices"];
  theme: ThemeTokens;
  width: number;
  height: number;
}

function resolveSpeakerBadgeColor(
  speakerId: string | undefined,
  voices: ProjectMeta["voices"],
  theme: ThemeTokens,
): string {
  if (!speakerId) return theme.accentPrimary;
  const cfg = voices?.[speakerId];
  if (cfg?.accentColor) return cfg.accentColor;
  const keys = voices ? Object.keys(voices) : [];
  const idx = keys.indexOf(speakerId);
  const palette = [theme.accentPrimary, theme.accentSecondary, theme.accentPositive];
  return idx >= 0 ? palette[idx % palette.length]! : theme.accentPrimary;
}

export const CaptionOverlay: React.FC<CaptionOverlayProps> = ({
  captions,
  voices,
  theme,
  width,
  height,
}) => {
  const frame = useCurrentFrame();
  const active = captions.find(
    (cap) => frame >= cap.startFrame && frame < cap.endFrame,
  );

  if (!active || !active.text.trim()) {
    return null;
  }

  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;
  const fontSize = Math.round((isPortrait ? 38 : 34) * scale);
  const speakerBadgeColor = active.speakerName
    ? resolveSpeakerBadgeColor(active.speakerId, voices, theme)
    : null;

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: Math.round((isPortrait ? 72 : 42) * scale),
        display: "flex",
        justifyContent: "center",
        paddingLeft: Math.round(48 * scale),
        paddingRight: Math.round(48 * scale),
        pointerEvents: "none",
        zIndex: 50,
      }}
    >
      <div
        style={{
          maxWidth: isPortrait ? "90%" : "78%",
          padding: `${Math.round(12 * scale)}px ${Math.round(28 * scale)}px`,
          borderRadius: Math.round(14 * scale),
          backgroundColor: theme.isDark
            ? "rgba(3, 20, 39, 0.90)"
            : "rgba(15, 23, 42, 0.86)",
          border: `1px solid ${theme.isDark ? theme.borderStrong : theme.borderSubtle}`,
          boxShadow: "0 12px 32px rgba(0, 0, 0, 0.42)",
          color: "#F8FAFC",
          fontFamily: theme.fontBody,
          fontSize,
          fontWeight: 600,
          lineHeight: 1.38,
          textAlign: "center",
        }}
      >
        {active.speakerName && speakerBadgeColor && (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              verticalAlign: "middle",
              marginRight: Math.round(12 * scale),
              padding: `${Math.round(2 * scale)}px ${Math.round(10 * scale)}px`,
              borderRadius: 999,
              backgroundColor: "rgba(255, 255, 255, 0.12)",
              border: `1px solid ${speakerBadgeColor}`,
              color: speakerBadgeColor,
              fontFamily: theme.fontMono,
              fontSize: Math.round(fontSize * 0.62),
              fontWeight: 700,
              lineHeight: 1.25,
            }}
          >
            {active.speakerName}
          </span>
        )}
        <span>{active.text}</span>
      </div>
    </div>
  );
};
