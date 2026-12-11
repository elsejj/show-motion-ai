import React from "react";
import type { StepsContent, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer, SceneHeader } from "./SceneContainer";

export interface StepsSceneProps {
  content: StepsContent;
  cues: VisualCue[];
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
}

export const StepsScene: React.FC<StepsSceneProps> = ({
  content,
  cues,
  theme,
  width,
  height,
  burnCaptions,
}) => {
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;
  const isHorizontal =
    !isPortrait && content.layout === "horizontal" && content.steps.length <= 3;

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
    >
      <SceneHeader
        title={content.title}
        theme={theme}
        scale={scale}
        isPortrait={isPortrait}
      />

      <div
        style={{
          flex: 1,
          display: isHorizontal ? "grid" : "flex",
          gridTemplateColumns: isHorizontal
            ? `repeat(${content.steps.length}, minmax(0, 1fr))`
            : undefined,
          flexDirection: isHorizontal ? undefined : "column",
          justifyContent: "center",
          gap: Math.round((isHorizontal ? 28 : 20) * scale),
        }}
      >
        {content.steps.map((step, idx) => (
          <RevealSlot key={step.id} id={step.id} cues={cues}>
            <EmphasisWrapper
              emphasis={step.emphasis}
              cues={cues}
              theme={theme}
              style={{
                height: isHorizontal ? "100%" : undefined,
                backgroundColor: theme.bgSurface,
                border: `1px solid ${theme.borderSubtle}`,
                borderRadius: Math.round(20 * scale),
                padding: `${Math.round(22 * scale)}px ${Math.round(28 * scale)}px`,
                display: "flex",
                flexDirection: isHorizontal ? "column" : "row",
                alignItems: isHorizontal ? "flex-start" : "center",
                gap: Math.round(22 * scale),
              }}
            >
              <div
                style={{
                  minWidth: Math.round(88 * scale),
                  padding: `${Math.round(8 * scale)}px ${Math.round(14 * scale)}px`,
                  borderRadius: Math.round(12 * scale),
                  backgroundColor: theme.bgElevated,
                  color: theme.accentPrimary,
                  fontFamily: theme.fontMono,
                  fontSize: Math.round(22 * scale),
                  fontWeight: 700,
                  textAlign: "center",
                  flexShrink: 0,
                }}
              >
                {step.label ?? `0${idx + 1}`}
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <FitText
                  text={step.title}
                  baseFontSize={Math.round((isPortrait ? 32 : 34) * scale)}
                  maxWeightedLength={16}
                  maxLines={2}
                  fontWeight={700}
                  color={theme.textPrimary}
                  emphasis={step.emphasis}
                  cues={cues}
                  theme={theme}
                />
                {step.description && (
                  <FitText
                    text={step.description}
                    baseFontSize={Math.round((isPortrait ? 24 : 25) * scale)}
                    maxWeightedLength={32}
                    maxLines={2}
                    fontWeight={400}
                    color={theme.textSecondary}
                    emphasis={step.emphasis}
                    cues={cues}
                    theme={theme}
                    style={{ marginTop: Math.round(6 * scale) }}
                  />
                )}
              </div>
            </EmphasisWrapper>
          </RevealSlot>
        ))}
      </div>
    </SceneContainer>
  );
};
