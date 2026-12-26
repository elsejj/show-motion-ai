import React, { useId } from "react";
import type { ChapterTrackState } from "../../shared/hydration/chapters";
import type { BrandKitConfig, ChartContent, VisualCue } from "../../shared/ir/types";
import { createSceneMetrics } from "../../shared/theme/scene-theme";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer, SceneHeader } from "./SceneContainer";
import { BarChartSvg } from "./charts/BarChartSvg";
import { ComboChartSvg } from "./charts/ComboChartSvg";
import { DivergingBarChartSvg } from "./charts/DivergingBarChartSvg";
import { FunnelChartSvg } from "./charts/FunnelChartSvg";
import { LineChartSvg } from "./charts/LineChartSvg";
import { PieChartView } from "./charts/PieChartView";
import {
  resolveComboSeriesRole,
  resolveSeriesColor,
  useChartAnimations,
} from "./charts/shared";

export interface ChartSceneProps {
  content: ChartContent;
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

export const ChartScene: React.FC<ChartSceneProps> = ({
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
  const uid = useId().replace(/:/g, "_");
  const { isPortrait, scale, s } = createSceneMetrics(width, height);
  const ct = theme.sceneTheme.ChartScene;
  const { seriesProgress, items } = useChartAnimations(content, cues);

  const insights = content.insights ?? [];
  const hasInsights = insights.length > 0;
  const showLegend =
    (content.chartType === "bar" ||
      content.chartType === "line" ||
      content.chartType === "diverging-bar" ||
      content.chartType === "combo") &&
    content.series.length > 0;

  const unitPillText =
    content.chartType === "combo" && content.secondaryUnit
      ? content.unit
        ? `UNIT: ${content.unit} / ${content.secondaryUnit}`
        : `UNIT: ${content.secondaryUnit}`
      : content.unit
        ? `UNIT: ${content.unit}`
        : null;

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
      sceneIndex={sceneIndex}
      totalScenes={totalScenes}
      deckTitle={deckTitle}
      badgeLabel={content.badge ?? "Data Chart"}
      templateTag=""
      footerTag={content.sourceNote ?? ""}
      bgPattern="grid"
      glowVariant="chart"
      brandKit={brandKit}
      chapterTrack={chapterTrack}
    >
      <SceneHeader
        title={content.title}
        subtitle={content.subtitle}
        theme={theme}
        scale={scale}
        isPortrait={isPortrait}
        rightSlot={
          unitPillText ? (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: `${s(6)}px ${s(12)}px`,
                borderRadius: s(8),
                backgroundColor: theme.bgSurface,
                border: `1px solid ${theme.borderSubtle}`,
                fontFamily: theme.fontMono,
                fontSize: s(isPortrait ? 18 : 16),
                color: theme.textSecondary,
              }}
            >
              {unitPillText}
            </div>
          ) : undefined
        }
      />

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "grid",
          gridTemplateColumns:
            !isPortrait && hasInsights
              ? `minmax(0, 1fr) ${s(ct.insightCard.width)}px`
              : "minmax(0, 1fr)",
          gridTemplateRows:
            isPortrait && hasInsights ? "minmax(0, 1fr) auto" : "minmax(0, 1fr)",
          gap: s(ct.card.gap),
        }}
      >
        {/* Main Chart Card */}
        <div
          style={{
            minHeight: 0,
            minWidth: 0,
            backgroundColor: theme.bgSurface,
            border: `1px solid ${theme.borderSubtle}`,
            borderRadius: s(ct.card.borderRadius),
            padding: s(ct.card.padding),
            boxShadow: ct.card.shadow,
            display: "flex",
            flexDirection: "column",
            gap: s(12),
          }}
        >
          {(showLegend || content.sourceNote) && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: s(12),
                flexWrap: "wrap",
                flexShrink: 0,
              }}
            >
              {showLegend ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: s(16),
                    flexWrap: "wrap",
                  }}
                >
                  {content.series.map((ser, sIdx) => {
                    const useSignSwatches =
                      (content.chartType === "bar" &&
                        Boolean(content.colorBySign) &&
                        content.series.length === 1) ||
                      (content.chartType === "diverging-bar" &&
                        ((content.colorBySign !== false &&
                          content.series.length === 1) ||
                          Boolean(content.colorBySign)));
                    const color = resolveSeriesColor(ser, sIdx, theme);
                    const prog = seriesProgress[sIdx] ?? 1;
                    const comboRole =
                      content.chartType === "combo"
                        ? resolveComboSeriesRole(ser, sIdx)
                        : null;

                    return (
                      <div
                        key={ser.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: s(8),
                          opacity: 0.25 + 0.75 * prog,
                          fontSize: s(isPortrait ? 18 : 16),
                          fontWeight: 600,
                          color: theme.textPrimary,
                        }}
                      >
                        {useSignSwatches ? (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 2,
                              flexShrink: 0,
                            }}
                          >
                            <span
                              style={{
                                width: s(9),
                                height: s(11),
                                borderRadius: 2,
                                backgroundColor: theme.accentPositive,
                              }}
                            />
                            <span
                              style={{
                                width: s(9),
                                height: s(11),
                                borderRadius: 2,
                                backgroundColor: theme.accentNegative,
                              }}
                            />
                          </span>
                        ) : comboRole?.renderAs === "line" ? (
                          <span
                            style={{
                              position: "relative",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              width: s(18),
                              height: s(11),
                              flexShrink: 0,
                            }}
                          >
                            <span
                              style={{
                                width: "100%",
                                height: 2.5,
                                borderRadius: 2,
                                backgroundColor: color,
                              }}
                            />
                            <span
                              style={{
                                position: "absolute",
                                width: s(7),
                                height: s(7),
                                borderRadius: "50%",
                                backgroundColor: theme.bgSurface,
                                border: `2px solid ${color}`,
                              }}
                            />
                          </span>
                        ) : (
                          <span
                            style={{
                              width: s(11),
                              height: s(11),
                              borderRadius: 3,
                              backgroundColor: color,
                              flexShrink: 0,
                            }}
                          />
                        )}
                        <span>{ser.name}</span>
                        {comboRole && (
                          <span
                            style={{
                              fontFamily: theme.fontMono,
                              fontSize: s(11),
                              color: theme.textMuted,
                            }}
                          >
                            {comboRole.yAxis === "right" ? "(右)" : "(左)"}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <span />
              )}

              {content.sourceNote && (
                <span
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: s(isPortrait ? 16 : 14),
                    color: theme.textMuted,
                  }}
                >
                  {content.sourceNote}
                </span>
              )}
            </div>
          )}

          <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex" }}>
            {content.chartType === "bar" && (
              <BarChartSvg
                content={content}
                cues={cues}
                theme={theme}
                isPortrait={isPortrait}
                hasInsights={hasInsights}
                seriesProgress={seriesProgress}
                items={items}
                uid={uid}
              />
            )}
            {content.chartType === "line" && (
              <LineChartSvg
                content={content}
                cues={cues}
                theme={theme}
                isPortrait={isPortrait}
                hasInsights={hasInsights}
                seriesProgress={seriesProgress}
                items={items}
                uid={uid}
              />
            )}
            {content.chartType === "diverging-bar" && (
              <DivergingBarChartSvg
                content={content}
                cues={cues}
                theme={theme}
                isPortrait={isPortrait}
                hasInsights={hasInsights}
                seriesProgress={seriesProgress}
                items={items}
                uid={uid}
              />
            )}
            {content.chartType === "combo" && (
              <ComboChartSvg
                content={content}
                cues={cues}
                theme={theme}
                isPortrait={isPortrait}
                hasInsights={hasInsights}
                seriesProgress={seriesProgress}
                items={items}
                uid={uid}
              />
            )}
            {content.chartType === "pie" && (
              <PieChartView
                content={content}
                theme={theme}
                isPortrait={isPortrait}
                scale={scale}
                seriesProgress={seriesProgress}
                items={items}
              />
            )}
            {content.chartType === "funnel" && (
              <FunnelChartSvg
                content={content}
                theme={theme}
                isPortrait={isPortrait}
                hasInsights={hasInsights}
                items={items}
              />
            )}
          </div>
        </div>

        {/* Optional Key Insights Strip/Sidebar */}
        {hasInsights && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: isPortrait
                ? `repeat(${insights.length}, minmax(0, 1fr))`
                : "1fr",
              gap: s(14),
              alignContent: isPortrait ? "stretch" : "center",
              minHeight: 0,
            }}
          >
            {insights.map((ins, idx) => (
              <RevealSlot key={ins.id} id={ins.id} cues={cues}>
                <EmphasisWrapper
                  emphasis={ins.emphasis}
                  cues={cues}
                  theme={theme}
                  style={{
                    height: "100%",
                    backgroundColor: theme.bgSurface,
                    border: `1px solid ${idx === 0 ? theme.borderStrong : theme.borderSubtle}`,
                    borderRadius: s(ct.insightCard.borderRadius),
                    padding: s(ct.insightCard.padding),
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    gap: s(8),
                  }}
                >
                  <span
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: s(ct.insightCard.labelFontSize),
                      color:
                        idx === 0 ? theme.accentPrimaryLight : theme.textSecondary,
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                    }}
                  >
                    {ins.label}
                  </span>
                  <FitText
                    text={ins.value}
                    baseFontSize={s(ct.insightCard.valueFontSize)}
                    maxWeightedLength={16}
                    maxLines={2}
                    lineHeight={1.15}
                    fontWeight={800}
                    fontFamily={theme.fontDisplay}
                    color={theme.textHeading}
                    emphasis={ins.emphasis}
                    cues={cues}
                    theme={theme}
                  />
                </EmphasisWrapper>
              </RevealSlot>
            ))}
          </div>
        )}
      </div>
    </SceneContainer>
  );
};
