import React from "react";
import type { CoverContent, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer } from "./SceneContainer";

export interface CoverSceneProps {
  content: CoverContent;
  cues: VisualCue[];
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
}

export const CoverScene: React.FC<CoverSceneProps> = ({
  content,
  cues,
  theme,
  width,
  height,
  burnCaptions,
}) => {
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
    >
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: isPortrait ? "flex-start" : "center",
          textAlign: isPortrait ? "left" : "center",
          gap: Math.round(28 * scale),
        }}
      >
        {content.eyebrow && (
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: `${Math.round(10 * scale)}px ${Math.round(22 * scale)}px`,
              borderRadius: 999,
              backgroundColor: theme.bgElevated,
              border: `1px solid ${theme.borderSubtle}`,
              color: theme.accentPrimary,
              fontSize: Math.round(22 * scale),
              fontWeight: 700,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
            }}
          >
            {content.eyebrow}
          </div>
        )}

        <FitText
          text={content.title}
          baseFontSize={Math.round((isPortrait ? 72 : 84) * scale)}
          maxWeightedLength={20}
          maxLines={3}
          lineHeight={1.15}
          fontWeight={800}
          fontFamily={theme.fontDisplay}
          color={theme.textPrimary}
          textAlign={isPortrait ? "left" : "center"}
          style={{ maxWidth: isPortrait ? "100%" : "86%" }}
        />

        <RevealSlot
          id={content.badgeId}
          cues={cues}
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: isPortrait ? "flex-start" : "center",
            gap: Math.round(24 * scale),
            maxWidth: isPortrait ? "100%" : "76%",
          }}
        >
          {content.subtitle && (
            <FitText
              text={content.subtitle}
              baseFontSize={Math.round((isPortrait ? 34 : 38) * scale)}
              maxWeightedLength={40}
              maxLines={3}
              lineHeight={1.4}
              fontWeight={500}
              fontFamily={theme.fontBody}
              color={theme.textSecondary}
              textAlign={isPortrait ? "left" : "center"}
            />
          )}

          {content.author && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: Math.round(12 * scale),
                marginTop: Math.round(8 * scale),
                fontSize: Math.round(24 * scale),
                color: theme.textSecondary,
              }}
            >
              <span
                style={{
                  width: Math.round(32 * scale),
                  height: Math.round(3 * scale),
                  backgroundColor: theme.accentPrimary,
                  borderRadius: 2,
                }}
              />
              <span>{content.author}</span>
            </div>
          )}
        </RevealSlot>
      </div>
    </SceneContainer>
  );
};
