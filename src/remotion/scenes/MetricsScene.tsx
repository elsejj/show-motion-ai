import React from "react";
import type { MetricCard, MetricsContent, VisualCue } from "../../shared/ir/types";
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
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
}

function resolveCardAccent(
  card: MetricCard,
  index: number,
  theme: ThemeTokens,
): { border: string; text: string; pillBg: string; pillBorder: string } {
  const mode =
    card.accent ??
    (index % 3 === 1 ? "secondary" : index % 3 === 2 ? "positive" : "primary");

  if (mode === "secondary") {
    return {
      border: theme.accentSecondary,
      text: theme.accentSecondaryLight,
      pillBg: theme.glowSecondary,
      pillBorder: theme.accentSecondary,
    };
  }
  if (mode === "positive") {
    return {
      border: theme.accentPositive,
      text: theme.accentPositive,
      pillBg: theme.glowPositive,
      pillBorder: theme.accentPositive,
    };
  }
  return {
    border: theme.accentPrimary,
    text: theme.accentPrimaryLight,
    pillBg: theme.highlightFill,
    pillBorder: theme.accentPrimary,
  };
}

export const MetricsScene: React.FC<MetricsSceneProps> = ({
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

  const cols = isPortrait ? 2 : content.cards.length;
  const hasContextStrip = Boolean(content.contextItems && content.contextItems.length > 0);
  const dotColors = [
    theme.accentPrimary,
    theme.accentSecondary,
    theme.accentPositive,
    theme.accentPrimaryLight,
  ];

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
      sceneIndex={sceneIndex}
      totalScenes={totalScenes}
      deckTitle={deckTitle}
      badgeLabel={content.badge ?? "Benchmark"}
      templateTag=""
      footerTag=""
      glowVariant="metrics"
      hideFooter={hasContextStrip}
    >
      <SceneHeader
        title={content.title}
        subtitle={content.subtitle}
        theme={theme}
        scale={scale}
        isPortrait={isPortrait}
      />

      {/* KPI Card Grid */}
      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          alignContent: "center",
          gap: px(24),
          minHeight: 0,
        }}
      >
        {content.cards.map((card, index) => {
          const accent = resolveCardAccent(card, index, theme);
          const isHighlighted = Boolean(
            card.highlighted ?? (content.cards.length === 3 && index === 1),
          );
          const trendColor =
            card.trend === "up"
              ? theme.accentPositive
              : card.trend === "down"
                ? theme.accentNegative
                : accent.text;

          const trendSymbol =
            card.trend === "up" ? "↑" : card.trend === "down" ? "↓" : "";

          return (
            <RevealSlot key={card.id} id={card.id} cues={cues}>
              <EmphasisWrapper
                emphasis={card.emphasis}
                cues={cues}
                theme={theme}
                style={{
                  height: "100%",
                  minHeight: isPortrait ? px(240) : px(290),
                  backgroundColor: isHighlighted ? theme.bgElevated : theme.bgSurface,
                  border: `1px solid ${isHighlighted ? accent.border : theme.borderSubtle}`,
                  borderRadius: px(16),
                  padding: `${px(28)}px ${px(28)}px`,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: px(16),
                  boxShadow: isHighlighted
                    ? `0 0 ${px(32)}px ${theme.glowSecondary}`
                    : "0 14px 36px rgba(0, 0, 0, 0.16)",
                }}
              >
                {/* Card Top Row: Eyebrow + Trend Pill */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: px(8),
                  }}
                >
                  <span
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: Math.round((isPortrait ? 18 : 17) * scale),
                      letterSpacing: "0.1em",
                      textTransform: "uppercase",
                      color: accent.text,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {card.eyebrow ?? card.label}
                  </span>

                  {card.delta && (
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: px(4),
                        padding: `${px(4)}px ${px(10)}px`,
                        borderRadius: 999,
                        backgroundColor:
                          card.trend === "flat" ? theme.highlightFill : theme.glowPositive,
                        border: `1px solid ${card.trend === "flat" ? theme.borderStrong : theme.borderSubtle}`,
                        color: trendColor,
                        fontFamily: theme.fontMono,
                        fontSize: Math.round((isPortrait ? 18 : 17) * scale),
                        fontWeight: 600,
                        flexShrink: 0,
                      }}
                    >
                      {trendSymbol && <span>{trendSymbol}</span>}
                      <span>{card.delta}</span>
                    </span>
                  )}
                </div>

                {/* Middle Hero Number + Unit + Label */}
                <div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "baseline",
                      flexWrap: "wrap",
                      gap: px(6),
                    }}
                  >
                    <FitText
                      text={card.value}
                      baseFontSize={Math.round((isPortrait ? 64 : 92) * scale)}
                      maxWeightedLength={12}
                      maxLines={1}
                      lineHeight={1.0}
                      fontWeight={800}
                      fontFamily={theme.fontDisplay}
                      color={theme.textHeading}
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    />
                    {card.unit && (
                      <span
                        style={{
                          fontFamily: theme.fontDisplay,
                          fontSize: Math.round((isPortrait ? 32 : 42) * scale),
                          fontWeight: 700,
                          color: accent.text,
                        }}
                      >
                        {card.unit}
                      </span>
                    )}
                  </div>

                  <FitText
                    text={card.label}
                    baseFontSize={Math.round((isPortrait ? 28 : 27) * scale)}
                    maxWeightedLength={14}
                    maxLines={2}
                    fontWeight={600}
                    color={theme.textPrimary}
                    style={{ marginTop: px(12) }}
                  />
                </div>

                {/* Bottom Caption */}
                {card.caption && (
                  <div
                    style={{
                      paddingTop: px(14),
                      borderTop: `1px solid ${theme.borderSubtle}`,
                    }}
                  >
                    <FitText
                      text={card.caption}
                      baseFontSize={Math.round((isPortrait ? 23 : 21) * scale)}
                      maxWeightedLength={24}
                      maxLines={2}
                      lineHeight={1.45}
                      fontWeight={400}
                      color={theme.textSecondary}
                      emphasis={card.emphasis}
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

      {/* Bottom Benchmark Context Strip */}
      {hasContextStrip && (
        <div
          style={{
            marginTop: px(18),
            padding: `${px(14)}px ${px(22)}px`,
            borderRadius: px(12),
            backgroundColor: theme.bgSurface,
            border: `1px solid ${theme.borderSubtle}`,
            display: "flex",
            flexWrap: isPortrait ? "wrap" : "nowrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: px(16),
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: px(isPortrait ? 16 : 24),
              minWidth: 0,
            }}
          >
            {content.contextItems!.map((item, idx) => (
              <React.Fragment key={`${item.label}-${idx}`}>
                {idx > 0 && !isPortrait && (
                  <div
                    style={{
                      width: 1,
                      height: px(16),
                      backgroundColor: theme.borderSubtle,
                    }}
                  />
                )}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: px(8),
                    fontFamily: theme.fontMono,
                    fontSize: Math.round((isPortrait ? 18 : 17) * scale),
                  }}
                >
                  <span
                    style={{
                      width: px(7),
                      height: px(7),
                      borderRadius: "50%",
                      backgroundColor: dotColors[idx % dotColors.length],
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ color: theme.textMuted }}>{item.label}:</span>
                  <span style={{ color: theme.textPrimary, fontWeight: 600 }}>
                    {item.value}
                  </span>
                </div>
              </React.Fragment>
            ))}
          </div>
          {!isPortrait && (
            <span
              style={{
                fontFamily: theme.fontMono,
                fontSize: Math.round(17 * scale),
                color: theme.textMuted,
                flexShrink: 0,
              }}
            >
              METRICS / KPI CARDS
            </span>
          )}
        </div>
      )}
    </SceneContainer>
  );
};
