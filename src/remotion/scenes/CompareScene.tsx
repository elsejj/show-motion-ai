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
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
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
  const px = (htmlPx: number) => Math.round(htmlPx * 1.5 * scale);
  const isPositive = column.tone === "positive";
  const isNegative = column.tone === "negative";
  const toneColor = resolveToneColor(column.tone, theme);

  const badgeText =
    column.badge ??
    (isPositive ? "RECOMMENDED" : isNegative ? "LEGACY" : "OPTION");

  return (
    <RevealSlot id={column.id} cues={cues} style={{ height: "100%", minHeight: 0 }}>
      <div
        style={{
          height: "100%",
          backgroundColor: isPositive ? theme.bgElevated : theme.bgSurface,
          border: `1px solid ${isPositive ? theme.borderStrong : theme.borderSubtle}`,
          borderRadius: px(16),
          padding: `${Math.round((isPortrait ? 30 : 34) * scale)}px ${Math.round((isPortrait ? 32 : 38) * scale)}px`,
          boxShadow: isPositive ? `0 0 ${px(40)}px ${theme.glowPrimary}` : undefined,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: px(16),
        }}
      >
        <div style={{ minHeight: 0 }}>
          {/* Column Header */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: px(12),
              marginBottom: Math.round((isPortrait ? 18 : 22) * scale),
            }}
          >
            <div style={{ minWidth: 0 }}>
              {column.eyebrow && (
                <div
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: Math.round((isPortrait ? 18 : 16) * scale),
                    textTransform: "uppercase",
                    letterSpacing: "0.14em",
                    color: isPositive ? theme.accentPrimaryLight : theme.textMuted,
                    marginBottom: px(4),
                  }}
                >
                  {column.eyebrow}
                </div>
              )}
              <FitText
                text={column.title}
                baseFontSize={Math.round((isPortrait ? 38 : 39) * scale)}
                maxWeightedLength={14}
                maxLines={2}
                fontWeight={700}
                fontFamily={theme.fontDisplay}
                color={isPositive ? theme.textHeading : theme.textPrimary}
              />
            </div>

            <span
              style={{
                padding: `${px(4)}px ${px(12)}px`,
                borderRadius: 999,
                backgroundColor: isPositive ? theme.highlightFill : theme.bgBadge,
                border: `1px solid ${isPositive ? theme.borderStrong : theme.borderSubtle}`,
                fontFamily: theme.fontMono,
                fontSize: Math.round((isPortrait ? 17 : 16) * scale),
                fontWeight: 600,
                color: isPositive ? theme.accentPrimaryLight : theme.textSecondary,
                flexShrink: 0,
              }}
            >
              {badgeText}
            </span>
          </div>

          {/* Items */}
          <div style={{ display: "flex", flexDirection: "column" }}>
            {column.items.map((item, idx) => {
              const isLast = idx === column.items.length - 1;
              const dividerColor = isPositive
                ? "rgba(56, 189, 248, 0.2)"
                : theme.borderSubtle;

              return (
                <RevealSlot key={item.id ?? `${column.id}_${idx}`} id={item.id} cues={cues}>
                  <EmphasisWrapper
                    emphasis={item.emphasis}
                    cues={cues}
                    theme={theme}
                    style={{
                      padding: `${Math.round((isPortrait ? 14 : 15) * scale)}px ${px(6)}px`,
                      borderBottom: isLast ? "none" : `1px solid ${dividerColor}`,
                      borderRadius: px(8),
                    }}
                  >
                    {item.value ? (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: px(14),
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <FitText
                            text={item.text}
                            baseFontSize={Math.round((isPortrait ? 26 : 23) * scale)}
                            maxWeightedLength={25}
                            maxLines={2}
                            fontWeight={400}
                            color={isPositive ? theme.textPrimary : theme.textSecondary}
                            emphasis={item.emphasis}
                            cues={cues}
                            theme={theme}
                          />
                        </div>
                        <div
                          style={{
                            textAlign: "right",
                            flexShrink: 0,
                            fontFamily: theme.fontMono,
                            fontSize: Math.round((isPortrait ? 25 : 24) * scale),
                            fontWeight: isPositive ? 700 : 600,
                            color: toneColor,
                          }}
                        >
                          <FitText
                            text={
                              item.valueNote
                                ? `${item.value} ${item.valueNote}`
                                : item.value
                            }
                            baseFontSize={Math.round((isPortrait ? 25 : 24) * scale)}
                            maxWeightedLength={22}
                            maxLines={1}
                            fontWeight={isPositive ? 700 : 600}
                            fontFamily={theme.fontMono}
                            color={toneColor}
                            emphasis={item.emphasis}
                            cues={cues}
                            theme={theme}
                          />
                        </div>
                      </div>
                    ) : (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: px(12),
                        }}
                      >
                        <span
                          style={{
                            width: px(7),
                            height: px(7),
                            borderRadius: "50%",
                            backgroundColor: toneColor,
                            marginTop: Math.round((isPortrait ? 12 : 10) * scale),
                            flexShrink: 0,
                          }}
                        />
                        <FitText
                          text={item.text}
                          baseFontSize={Math.round((isPortrait ? 28 : 25) * scale)}
                          maxWeightedLength={25}
                          maxLines={2}
                          fontWeight={500}
                          color={isPositive ? theme.textHeading : theme.textPrimary}
                          emphasis={item.emphasis}
                          cues={cues}
                          theme={theme}
                        />
                      </div>
                    )}
                  </EmphasisWrapper>
                </RevealSlot>
              );
            })}
          </div>
        </div>

        {/* Optional Bottom Summary Box */}
        {column.summary && (
          <div
            style={{
              padding: `${px(12)}px ${px(16)}px`,
              borderRadius: px(12),
              backgroundColor: isPositive
                ? theme.highlightFill
                : theme.isDark
                  ? "rgba(3, 20, 39, 0.72)"
                  : theme.bgElevated,
              border: `1px solid ${isPositive ? theme.borderStrong : theme.borderSubtle}`,
            }}
          >
            <FitText
              text={column.summary}
              baseFontSize={Math.round((isPortrait ? 23 : 21) * scale)}
              maxWeightedLength={36}
              maxLines={2}
              lineHeight={1.45}
              color={isPositive ? theme.accentPrimaryLight : theme.textMuted}
            />
          </div>
        )}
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
  sceneIndex,
  totalScenes,
  deckTitle,
}) => {
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;
  const px = (htmlPx: number) => Math.round(htmlPx * 1.5 * scale);

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
      sceneIndex={sceneIndex}
      totalScenes={totalScenes}
      deckTitle={deckTitle}
      badgeLabel={content.badge ?? "Trade-Off"}
      templateTag=""
      footerTag=""
      glowVariant="compare"
    >
      <SceneHeader
        title={content.title}
        subtitle={content.subtitle}
        theme={theme}
        scale={scale}
        isPortrait={isPortrait}
      />

      <div
        style={{
          position: "relative",
          flex: 1,
          display: "grid",
          gridTemplateColumns: isPortrait ? "1fr" : "1fr 1fr",
          gridTemplateRows: isPortrait ? "1fr 1fr" : "1fr",
          gap: Math.round((isPortrait ? 22 : 42) * scale),
          minHeight: 0,
        }}
      >
        {/* Center VS Badge */}
        {!isPortrait && (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              transform: "translate(-50%, -50%)",
              zIndex: 20,
              width: px(48),
              height: px(48),
              borderRadius: "50%",
              backgroundColor: theme.bgCanvas,
              border: `2px solid ${theme.borderSubtle}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: theme.fontMono,
              fontSize: Math.round(21 * scale),
              fontWeight: 700,
              color: theme.accentPrimaryLight,
              boxShadow: "0 14px 32px rgba(0, 0, 0, 0.35)",
            }}
          >
            VS
          </div>
        )}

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
