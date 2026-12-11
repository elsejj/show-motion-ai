import React from "react";
import { useCurrentFrame } from "remotion";
import type { CaptionSegment } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";

export interface CaptionOverlayProps {
  captions: CaptionSegment[];
  theme: ThemeTokens;
  width: number;
  height: number;
}

export const CaptionOverlay: React.FC<CaptionOverlayProps> = ({
  captions,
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
        {active.text}
      </div>
    </div>
  );
};
