import React from "react";
import type { CompareColumn, CompareContent, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer, SceneHeader } from "./SceneContainer";

export interface CompareSceneProps {
  content: CompareContent;
  cues: VisualCue[];
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
}

function resolveToneColor(
  tone: CompareColumn["tone"],
  theme: ThemeTokens,
): string {
  if (tone === "positive") return theme.accentPositive;
  if (tone === "negative") return theme.accentNegative;
  return theme.accentPrimary;
}

const CompareColumnCard: React.FC<{
  column: CompareColumn;
  cues: VisualCue[];
  theme: ThemeTokens;
  scale: number;
  isPortrait: boolean;
}> = ({ column, cues, theme, scale, isPortrait }) => {
  const toneColor = resolveToneColor(column.tone, theme);

  return (
    <RevealSlot id={column.id} cues={cues} style={{ height: "100%" }}>
      <div
        style={{
          height: "100%",
          backgroundColor: theme.bgSurface,
          border: `1px solid ${theme.borderSubtle}`,
          borderTop: `${Math.round(6 * scale)}px solid ${toneColor}`,
          borderRadius: Math.round(22 * scale),
          padding: `${Math.round(28 * scale)}px ${Math.round(32 * scale)}px`,
          display: "flex",
          flexDirection: "column",
          gap: Math.round(20 * scale),
        }}
      >
        <FitText
          text={column.title}
          baseFontSize={Math.round((isPortrait ? 34 : 36) * scale)}
          maxWeightedLength={14}
          maxLines={2}
          fontWeight={700}
          color={toneColor}
        />

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: Math.round(16 * scale),
          }}
        >
          {column.items.map((item, idx) => (
            <RevealSlot key={item.id ?? `${column.id}_${idx}`} id={item.id} cues={cues}>
              <EmphasisWrapper
                emphasis={item.emphasis}
                cues={cues}
                theme={theme}
                style={{
                  backgroundColor: theme.bgElevated,
                  borderRadius: Math.round(14 * scale),
                  padding: `${Math.round(16 * scale)}px ${Math.round(20 * scale)}px`,
                  display: "flex",
                  alignItems: "flex-start",
                  gap: Math.round(14 * scale),
                }}
              >
                <span
                  style={{
                    width: Math.round(10 * scale),
                    height: Math.round(10 * scale),
                    borderRadius: "50%",
                    backgroundColor: toneColor,
                    marginTop: Math.round(12 * scale),
                    flexShrink: 0,
                  }}
                />
                <FitText
                  text={item.text}
                  baseFontSize={Math.round((isPortrait ? 26 : 27) * scale)}
                  maxWeightedLength={25}
                  maxLines={3}
                  fontWeight={500}
                  color={theme.textPrimary}
                  emphasis={item.emphasis}
                  cues={cues}
                  theme={theme}
                />
              </EmphasisWrapper>
            </RevealSlot>
          ))}
        </div>
      </div>
    </RevealSlot>
  );
};

export const CompareScene: React.FC<CompareSceneProps> = ({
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
          gridTemplateColumns: isPortrait ? "1fr" : "1fr 1fr",
          gridTemplateRows: isPortrait ? "1fr 1fr" : "1fr",
          gap: Math.round(28 * scale),
          minHeight: 0,
        }}
      >
        <CompareColumnCard
          column={content.slots.left}
          cues={cues}
          theme={theme}
          scale={scale}
          isPortrait={isPortrait}
        />
        <CompareColumnCard
          column={content.slots.right}
          cues={cues}
          theme={theme}
          scale={scale}
          isPortrait={isPortrait}
        />
      </div>
    </SceneContainer>
  );
};
