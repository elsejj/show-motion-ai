import React from "react";
import type { ChapterTrackState } from "../../shared/hydration/chapters";
import type { BrandKitConfig, CompareColumn, CompareContent, VisualCue } from "../../shared/ir/types";
import {
  createSceneMetrics,
  scaleThemeValue,
  type ResponsiveValue,
} from "../../shared/theme/scene-theme";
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
  brandKit?: BrandKitConfig;
  chapterTrack?: ChapterTrackState | null;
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
  const cardTheme = theme.sceneTheme.CompareScene.columnCard;
  const s = (value: ResponsiveValue<number>) => scaleThemeValue(value, isPortrait, scale);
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
          borderRadius: s(cardTheme.borderRadius),
          padding: `${s(cardTheme.paddingY)}px ${s(cardTheme.paddingX)}px`,
          boxShadow: isPositive
            ? `0 0 ${s(cardTheme.highlightGlowBlur)}px ${theme.glowPrimary}`
            : undefined,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: s(cardTheme.gap),
        }}
      >
        <div style={{ minHeight: 0 }}>
          {/* Column Header */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: s(cardTheme.headerGap),
              marginBottom: s(cardTheme.headerMarginBottom),
            }}
          >
            <div style={{ minWidth: 0 }}>
              {column.eyebrow && (
                <div
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: s(cardTheme.eyebrowFontSize),
                    textTransform: "uppercase",
                    letterSpacing: cardTheme.eyebrowLetterSpacing,
                    color: isPositive ? theme.accentPrimaryLight : theme.textMuted,
                    marginBottom: s(cardTheme.eyebrowMarginBottom),
                  }}
                >
                  {column.eyebrow}
                </div>
              )}
              <FitText
                text={column.title}
                baseFontSize={s(cardTheme.titleFontSize)}
                maxWeightedLength={cardTheme.titleMaxWeightedLength}
                maxLines={cardTheme.titleMaxLines}
                fontWeight={cardTheme.titleFontWeight}
                fontFamily={theme.fontDisplay}
                color={isPositive ? theme.textHeading : theme.textPrimary}
              />
            </div>

            <span
              style={{
                padding: `${s(cardTheme.badgePaddingY)}px ${s(cardTheme.badgePaddingX)}px`,
                borderRadius: 999,
                backgroundColor: isPositive ? theme.highlightFill : theme.bgBadge,
                border: `1px solid ${isPositive ? theme.borderStrong : theme.borderSubtle}`,
                fontFamily: theme.fontMono,
                fontSize: s(cardTheme.badgeFontSize),
                fontWeight: cardTheme.badgeFontWeight,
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
                ? cardTheme.positiveDividerColor
                : theme.borderSubtle;

              return (
                <RevealSlot key={item.id ?? `${column.id}_${idx}`} id={item.id} cues={cues}>
                  <EmphasisWrapper
                    emphasis={item.emphasis}
                    cues={cues}
                    theme={theme}
                    style={{
                      padding: `${s(cardTheme.itemPaddingY)}px ${s(cardTheme.itemPaddingX)}px`,
                      borderBottom: isLast ? "none" : `1px solid ${dividerColor}`,
                      borderRadius: s(cardTheme.itemRadius),
                    }}
                  >
                    {item.value ? (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: s(cardTheme.itemRowGap),
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <FitText
                            text={item.text}
                            baseFontSize={s(cardTheme.itemTextWithValueFontSize)}
                            maxWeightedLength={cardTheme.itemMaxWeightedLength}
                            maxLines={cardTheme.itemMaxLines}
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
                            fontSize: s(cardTheme.itemValueFontSize),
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
                            baseFontSize={s(cardTheme.itemValueFontSize)}
                            maxWeightedLength={cardTheme.itemValueMaxWeightedLength}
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
                          gap: s(cardTheme.itemBulletRowGap),
                        }}
                      >
                        <span
                          style={{
                            width: s(cardTheme.itemBulletSize),
                            height: s(cardTheme.itemBulletSize),
                            borderRadius: "50%",
                            backgroundColor: toneColor,
                            marginTop: s(cardTheme.itemBulletMarginTop),
                            flexShrink: 0,
                          }}
                        />
                        <FitText
                          text={item.text}
                          baseFontSize={s(cardTheme.itemTextFontSize)}
                          maxWeightedLength={cardTheme.itemMaxWeightedLength}
                          maxLines={cardTheme.itemMaxLines}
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
              padding: `${s(cardTheme.summaryPaddingY)}px ${s(cardTheme.summaryPaddingX)}px`,
              borderRadius: s(cardTheme.summaryRadius),
              backgroundColor: isPositive
                ? theme.highlightFill
                : cardTheme.neutralSummaryBg || theme.bgElevated,
              border: `1px solid ${isPositive ? theme.borderStrong : theme.borderSubtle}`,
            }}
          >
            <FitText
              text={column.summary}
              baseFontSize={s(cardTheme.summaryFontSize)}
              maxWeightedLength={cardTheme.summaryMaxWeightedLength}
              maxLines={cardTheme.summaryMaxLines}
              lineHeight={cardTheme.summaryLineHeight}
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
  brandKit,
  chapterTrack,
}) => {
  const { isPortrait, scale, s } = createSceneMetrics(width, height);
  const st = theme.sceneTheme.CompareScene;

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
      brandKit={brandKit}
      chapterTrack={chapterTrack}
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
          gap: s(st.gridGap),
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
              width: s(st.vsBadge.size),
              height: s(st.vsBadge.size),
              borderRadius: "50%",
              backgroundColor: theme.bgCanvas,
              border: `${st.vsBadge.borderWidth}px solid ${theme.borderSubtle}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: theme.fontMono,
              fontSize: s(st.vsBadge.fontSize),
              fontWeight: st.vsBadge.fontWeight,
              color: theme.accentPrimaryLight,
              boxShadow: st.vsBadge.shadow,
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
