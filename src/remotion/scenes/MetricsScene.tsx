import React from "react";
import type { BrandKitConfig, MetricCard, MetricsContent, VisualCue } from "../../shared/ir/types";
import { createSceneMetrics } from "../../shared/theme/scene-theme";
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
  brandKit?: BrandKitConfig;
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
  brandKit,
}) => {
  const { isPortrait, scale, s } = createSceneMetrics(width, height);
  const st = theme.sceneTheme.MetricsScene;
  const ct = st.card;
  const cs = st.contextStrip;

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
      brandKit={brandKit}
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
          gap: s(st.gridGap),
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
                  minHeight: s(ct.minHeight),
                  backgroundColor: isHighlighted ? theme.bgElevated : theme.bgSurface,
                  border: `1px solid ${isHighlighted ? accent.border : theme.borderSubtle}`,
                  borderRadius: s(ct.borderRadius),
                  padding: `${s(ct.padding)}px ${s(ct.padding)}px`,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: s(ct.gap),
                  boxShadow: isHighlighted
                    ? `0 0 ${s(ct.highlightGlowBlur)}px ${theme.glowSecondary}`
                    : ct.defaultShadow,
                }}
              >
                {/* Card Top Row: Eyebrow + Trend Pill */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: s(ct.topRowGap),
                  }}
                >
                  <span
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: s(ct.eyebrowFontSize),
                      letterSpacing: ct.eyebrowLetterSpacing,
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
                        gap: s(ct.deltaGap),
                        padding: `${s(ct.deltaPaddingY)}px ${s(ct.deltaPaddingX)}px`,
                        borderRadius: 999,
                        backgroundColor:
                          card.trend === "flat" ? theme.highlightFill : theme.glowPositive,
                        border: `1px solid ${card.trend === "flat" ? theme.borderStrong : theme.borderSubtle}`,
                        color: trendColor,
                        fontFamily: theme.fontMono,
                        fontSize: s(ct.deltaFontSize),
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
                      gap: s(ct.valueGroupGap),
                    }}
                  >
                    <FitText
                      text={card.value}
                      baseFontSize={s(ct.valueFontSize)}
                      maxWeightedLength={ct.valueMaxWeightedLength}
                      maxLines={ct.valueMaxLines}
                      lineHeight={ct.valueLineHeight}
                      fontWeight={800}
                      fontFamily={theme.fontDisplay}
                      color={theme.textHeading}
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    />
                    {card.unit && (
                      <span
                        style={{
                          fontFamily: theme.fontDisplay,
                          fontSize: s(ct.unitFontSize),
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
                    baseFontSize={s(ct.labelFontSize)}
                    maxWeightedLength={ct.labelMaxWeightedLength}
                    maxLines={ct.labelMaxLines}
                    fontWeight={600}
                    color={theme.textPrimary}
                    style={{ marginTop: s(ct.labelMarginTop) }}
                  />
                </div>

                {/* Bottom Caption */}
                {card.caption && (
                  <div
                    style={{
                      paddingTop: s(ct.captionPaddingTop),
                      borderTop: `1px solid ${theme.borderSubtle}`,
                    }}
                  >
                    <FitText
                      text={card.caption}
                      baseFontSize={s(ct.captionFontSize)}
                      maxWeightedLength={ct.captionMaxWeightedLength}
                      maxLines={ct.captionMaxLines}
                      lineHeight={ct.captionLineHeight}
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
            marginTop: s(cs.marginTop),
            padding: `${s(cs.paddingY)}px ${s(cs.paddingX)}px`,
            borderRadius: s(cs.borderRadius),
            backgroundColor: theme.bgSurface,
            border: `1px solid ${theme.borderSubtle}`,
            display: "flex",
            flexWrap: isPortrait ? "wrap" : "nowrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: s(cs.gap),
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: s(cs.itemsGap),
              minWidth: 0,
            }}
          >
            {content.contextItems!.map((item, idx) => (
              <React.Fragment key={`${item.label}-${idx}`}>
                {idx > 0 && !isPortrait && (
                  <div
                    style={{
                      width: 1,
                      height: s(cs.dividerHeight),
                      backgroundColor: theme.borderSubtle,
                    }}
                  />
                )}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: s(cs.itemGap),
                    fontFamily: theme.fontMono,
                    fontSize: s(cs.itemFontSize),
                  }}
                >
                  <span
                    style={{
                      width: s(cs.dotSize),
                      height: s(cs.dotSize),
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
                fontSize: s(cs.rightTagFontSize),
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
