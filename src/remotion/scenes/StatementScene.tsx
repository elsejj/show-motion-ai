import React from "react";
import type { StatementContent, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer } from "./SceneContainer";

export interface StatementSceneProps {
  content: StatementContent;
  cues: VisualCue[];
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
}

export const StatementScene: React.FC<StatementSceneProps> = ({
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
          alignItems: "center",
          textAlign: "center",
          gap: Math.round(32 * scale),
        }}
      >
        {content.eyebrow && (
          <FitText
            text={content.eyebrow}
            baseFontSize={Math.round(24 * scale)}
            maxWeightedLength={18}
            maxLines={1}
            fontWeight={700}
            color={theme.accentPrimary}
            style={{ letterSpacing: "0.14em", textTransform: "uppercase" }}
          />
        )}

        <RevealSlot
          id={content.statement.id}
          cues={cues}
          style={{
            width: isPortrait ? "100%" : "86%",
          }}
        >
          <EmphasisWrapper
            emphasis={content.statement.emphasis}
            cues={cues}
            theme={theme}
            style={{
              backgroundColor: theme.bgSurface,
              border: `1px solid ${theme.borderSubtle}`,
              borderRadius: Math.round(28 * scale),
              padding: `${Math.round(52 * scale)}px ${Math.round((isPortrait ? 38 : 64) * scale)}px`,
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.16)",
            }}
          >
            <FitText
              text={content.statement.text}
              baseFontSize={Math.round((isPortrait ? 52 : 60) * scale)}
              maxWeightedLength={45}
              maxLines={4}
              lineHeight={1.32}
              fontWeight={700}
              fontFamily={theme.fontDisplay}
              color={theme.textPrimary}
              textAlign="center"
              emphasis={content.statement.emphasis}
              cues={cues}
              theme={theme}
            />
          </EmphasisWrapper>
        </RevealSlot>

        {content.attribution && (
          <FitText
            text={`— ${content.attribution}`}
            baseFontSize={Math.round(26 * scale)}
            maxWeightedLength={32}
            maxLines={2}
            fontWeight={500}
            color={theme.textSecondary}
          />
        )}
      </div>
    </SceneContainer>
  );
};
