import React from "react";
import type { MetricsContent, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer, SceneHeader } from "./SceneContainer";

export interface MetricsSceneProps {
  content: MetricsContent;
  cues: VisualCue[];
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
}

export const MetricsScene: React.FC<MetricsSceneProps> = ({
  content,
  cues,
  theme,
  width,
  height,
  burnCaptions,
}) => {
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;
  const cols = isPortrait ? 2 : content.cards.length;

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
          display: "grid",
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          alignContent: "center",
          gap: Math.round(28 * scale),
        }}
      >
        {content.cards.map((card) => {
          const trendColor =
            card.trend === "up"
              ? theme.accentPositive
              : card.trend === "down"
                ? theme.accentNegative
                : theme.accentPrimary;

          return (
            <RevealSlot key={card.id} id={card.id} cues={cues}>
              <EmphasisWrapper
                emphasis={card.emphasis}
                cues={cues}
                theme={theme}
                style={{
                  height: "100%",
                  backgroundColor: theme.bgSurface,
                  border: `1px solid ${theme.borderSubtle}`,
                  borderRadius: Math.round(24 * scale),
                  padding: `${Math.round(34 * scale)}px ${Math.round(30 * scale)}px`,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: Math.round(18 * scale),
                  boxShadow: "0 16px 40px rgba(0, 0, 0, 0.14)",
                }}
              >
                <FitText
                  text={card.label}
                  baseFontSize={Math.round((isPortrait ? 26 : 28) * scale)}
                  maxWeightedLength={14}
                  maxLines={2}
                  fontWeight={600}
                  color={theme.textSecondary}
                />

                <div>
                  <FitText
                    text={card.value}
                    baseFontSize={Math.round((isPortrait ? 56 : 68) * scale)}
                    maxWeightedLength={12}
                    maxLines={1}
                    lineHeight={1.1}
                    fontWeight={800}
                    fontFamily={theme.fontDisplay}
                    color={theme.accentPrimary}
                  />

                  {card.delta && (
                    <div
                      style={{
                        marginTop: Math.round(12 * scale),
                        display: "inline-flex",
                        alignItems: "center",
                        gap: Math.round(8 * scale),
                        padding: `${Math.round(6 * scale)}px ${Math.round(14 * scale)}px`,
                        borderRadius: 999,
                        backgroundColor: theme.bgElevated,
                        color: trendColor,
                        fontSize: Math.round(21 * scale),
                        fontWeight: 700,
                      }}
                    >
                      <span>
                        {card.trend === "up"
                          ? "▲"
                          : card.trend === "down"
                            ? "▼"
                            : "●"}
                      </span>
                      <span>{card.delta}</span>
                    </div>
                  )}
                </div>

                {card.caption && (
                  <FitText
                    text={card.caption}
                    baseFontSize={Math.round((isPortrait ? 22 : 24) * scale)}
                    maxWeightedLength={24}
                    maxLines={2}
                    fontWeight={400}
                    color={theme.textSecondary}
                    emphasis={card.emphasis}
                    cues={cues}
                    theme={theme}
                  />
                )}
              </EmphasisWrapper>
            </RevealSlot>
          );
        })}
      </div>
    </SceneContainer>
  );
};
