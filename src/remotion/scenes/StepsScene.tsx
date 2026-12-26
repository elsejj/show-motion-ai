import React, { useMemo } from "react";
import { useCurrentFrame } from "remotion";
import type { ChapterTrackState } from "../../shared/hydration/chapters";
import type { BrandKitConfig, StepsContent, VisualCue } from "../../shared/ir/types";
import {
  createSceneMetrics,
  scaleThemeValue,
  type ResponsiveValue,
} from "../../shared/theme/scene-theme";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper, useMarkProgress } from "../primitives/EmphasisWrapper";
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
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
  brandKit?: BrandKitConfig;
  chapterTrack?: ChapterTrackState | null;
}

interface StepPalette {
  text: string;
  bg: string;
  border: string;
  shadow: string;
}

function getStepBadgePalette(idx: number, theme: ThemeTokens): StepPalette {
  const slot = idx % 4;
  if (slot === 2) {
    return {
      text: theme.accentSecondaryLight,
      bg: theme.isDark ? "rgba(129, 140, 248, 0.16)" : theme.glowSecondary,
      border: theme.isDark ? "rgba(129, 140, 248, 0.50)" : theme.accentSecondary,
      shadow: theme.glowSecondary,
    };
  }
  if (slot === 3) {
    return {
      text: theme.accentPositive,
      bg: theme.isDark ? "rgba(78, 230, 170, 0.15)" : theme.glowPositive,
      border: theme.isDark ? "rgba(78, 230, 170, 0.50)" : theme.accentPositive,
      shadow: theme.glowPositive,
    };
  }
  return {
    text: theme.accentPrimaryLight,
    bg: theme.isDark ? "rgba(56, 189, 248, 0.14)" : theme.highlightFill,
    border: theme.isDark ? "rgba(56, 189, 248, 0.48)" : theme.borderStrong,
    shadow: theme.glowPrimary,
  };
}

function estimateMonoTextWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    units += code <= 0x7f ? 0.64 : 1.05;
  }
  return Math.ceil(units * fontSize);
}

const StepCard: React.FC<{
  step: StepsContent["steps"][number];
  index: number;
  cues: VisualCue[];
  theme: ThemeTokens;
  scale: number;
  isPortrait: boolean;
  isHorizontal: boolean;
  isDenseLandscape: boolean;
  isAutoActive: boolean;
  metricBoxWidth: number;
}> = ({
  step,
  index,
  cues,
  theme,
  scale,
  isPortrait,
  isHorizontal,
  isDenseLandscape,
  isAutoActive,
  metricBoxWidth,
}) => {
    const st = theme.sceneTheme.StepsScene;
    const s = (value: ResponsiveValue<number>) => scaleThemeValue(value, isPortrait, scale);
    const markProgress = useMarkProgress(step.emphasis, cues);
    const isHighlighted = Boolean(step.highlighted || isAutoActive || markProgress > 0.2);
    const palette = getStepBadgePalette(index, theme);
    const badgeText = step.label ?? `0${index + 1}`;

    if (isHorizontal) {
      const ht = st.horizontal;
      const denseFive = isDenseLandscape;
      return (
        <RevealSlot id={step.id} cues={cues} style={{ height: "100%" }}>
          <EmphasisWrapper
            emphasis={step.emphasis}
            cues={cues}
            theme={theme}
            style={{
              height: "100%",
              backgroundColor: isHighlighted ? theme.bgElevated : theme.bgSurface,
              border: `1px solid ${isHighlighted ? theme.borderStrong : theme.borderSubtle}`,
              borderRadius: s(ht.cardRadius),
              padding: denseFive ? Math.round(s(ht.cardPadding) * 0.82) : s(ht.cardPadding),
              boxShadow: isHighlighted
                ? `0 0 ${s(ht.cardHighlightGlowBlur)}px ${theme.glowPrimary}`
                : undefined,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <div>
              {/* Card top row: prominent step number badge + tag */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: s(ht.headerGap),
                  marginBottom: s(ht.headerMarginBottom),
                }}
              >
                <div
                  style={{
                    minWidth: s(ht.badgeSize),
                    height: s(ht.badgeSize),
                    padding: `0 ${s(ht.badgePaddingX)}px`,
                    borderRadius: s(ht.badgeRadius),
                    backgroundColor: isHighlighted ? theme.accentPrimary : palette.bg,
                    border: `1.5px solid ${isHighlighted ? theme.accentPrimary : palette.border}`,
                    color: isHighlighted ? st.activeBadgeTextColor : palette.text,
                    fontFamily: theme.fontMono,
                    fontSize: s(ht.badgeFontSize),
                    fontWeight: ht.badgeFontWeight,
                    letterSpacing: "0.02em",
                    boxShadow: isHighlighted
                      ? `0 0 ${s(ht.badgeHighlightGlowBlur)}px ${theme.glowPrimary}`
                      : `0 4px ${s(ht.badgeShadowBlur)}px ${palette.shadow}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  {badgeText}
                </div>

                {step.tag && (
                  <span
                    style={{
                      padding: isHighlighted
                        ? `${s(ht.tagPaddingY)}px ${s(ht.tagPaddingX)}px`
                        : 0,
                      borderRadius: s(ht.tagRadius),
                      backgroundColor: isHighlighted
                        ? theme.highlightFill
                        : "transparent",
                      border: isHighlighted
                        ? `1px solid ${theme.borderStrong}`
                        : "none",
                      fontFamily: theme.fontMono,
                      fontSize: s(ht.tagFontSize),
                      letterSpacing: ht.tagLetterSpacing,
                      textTransform: "uppercase",
                      color: isHighlighted ? theme.accentPrimaryLight : theme.textMuted,
                      fontWeight: isHighlighted ? 600 : 500,
                    }}
                  >
                    {step.tag}
                  </span>
                )}
              </div>

              <FitText
                text={step.title}
                baseFontSize={s(denseFive ? ht.denseTitleFontSize : ht.titleFontSize)}
                maxWeightedLength={ht.titleMaxWeightedLength}
                maxLines={ht.titleMaxLines}
                lineHeight={ht.titleLineHeight}
                fontWeight={ht.titleFontWeight}
                fontFamily={theme.fontDisplay}
                color={theme.textHeading}
                emphasis={step.emphasis}
                cues={cues}
                theme={theme}
              />

              {step.description && (
                <FitText
                  text={step.description}
                  baseFontSize={s(denseFive ? ht.denseDescriptionFontSize : ht.descriptionFontSize)}
                  maxWeightedLength={ht.descriptionMaxWeightedLength}
                  maxLines={ht.descriptionMaxLines}
                  lineHeight={ht.descriptionLineHeight}
                  fontWeight={400}
                  color={isHighlighted ? theme.textPrimary : theme.textSecondary}
                  emphasis={step.emphasis}
                  cues={cues}
                  theme={theme}
                  style={{ marginTop: s(ht.descriptionMarginTop) }}
                />
              )}
            </div>

            {(step.metricLabel || step.metricValue) && (
              <div
                style={{
                  paddingTop: s(ht.footerPaddingTop),
                  marginTop: s(ht.footerMarginTop),
                  borderTop: `1px solid ${isHighlighted ? theme.borderStrong : theme.borderSubtle}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: s(ht.footerGap),
                }}
              >
                <span
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: s(denseFive ? ht.denseMetricLabelFontSize : ht.metricLabelFontSize),
                    color: isHighlighted ? theme.accentPrimaryLight : theme.textMuted,
                  }}
                >
                  {step.metricLabel ?? "Metric"}
                </span>
                {step.metricValue && (
                  <span
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: s(denseFive ? ht.denseMetricValueFontSize : ht.metricValueFontSize),
                      fontWeight: 700,
                      color: isHighlighted ? theme.accentPositive : palette.text,
                    }}
                  >
                    {step.metricValue}
                  </span>
                )}
              </div>
            )}
          </EmphasisWrapper>
        </RevealSlot>
      );
    }

    const vt = st.vertical;
    return (
      <RevealSlot id={step.id} cues={cues}>
        <EmphasisWrapper
          emphasis={step.emphasis}
          cues={cues}
          theme={theme}
          style={{
            backgroundColor: isHighlighted ? theme.bgElevated : theme.bgSurface,
            border: `1px solid ${isHighlighted ? theme.borderStrong : theme.borderSubtle}`,
            borderRadius: s(vt.cardRadius),
            padding: `${s(isDenseLandscape ? vt.denseCardPaddingY : vt.cardPaddingY)}px ${s(vt.cardPaddingX)}px`,
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: s(vt.cardGap),
            boxShadow: isHighlighted
              ? `0 0 ${s(vt.cardHighlightGlowBlur)}px ${theme.glowPrimary}`
              : undefined,
          }}
        >
          <div
            style={{
              minWidth: s(vt.badgeMinWidth),
              height: s(isDenseLandscape ? vt.denseBadgeHeight : vt.badgeHeight),
              padding: `0 ${s(vt.badgePaddingX)}px`,
              borderRadius: s(vt.badgeRadius),
              backgroundColor: isHighlighted ? theme.accentPrimary : palette.bg,
              border: `1.5px solid ${isHighlighted ? theme.accentPrimary : palette.border}`,
              color: isHighlighted ? st.activeBadgeTextColor : palette.text,
              fontFamily: theme.fontMono,
              fontSize: s(vt.badgeFontSize),
              fontWeight: vt.badgeFontWeight,
              boxShadow: isHighlighted
                ? `0 0 ${s(vt.badgeHighlightGlowBlur)}px ${theme.glowPrimary}`
                : `0 4px ${s(vt.badgeShadowBlur)}px ${palette.shadow}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            {badgeText}
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: s(vt.titleRowGap) }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <FitText
                  text={step.title}
                  baseFontSize={s(vt.titleFontSize)}
                  maxWeightedLength={vt.titleMaxWeightedLength}
                  maxLines={vt.titleMaxLines}
                  lineHeight={1.25}
                  fontWeight={vt.titleFontWeight}
                  fontFamily={theme.fontDisplay}
                  color={theme.textHeading}
                  emphasis={step.emphasis}
                  cues={cues}
                  theme={theme}
                />
              </div>
              {step.tag && (
                <span
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: s(vt.tagFontSize),
                    color: isHighlighted ? theme.accentPrimaryLight : theme.textMuted,
                    textTransform: "uppercase",
                    letterSpacing: vt.tagLetterSpacing,
                    flexShrink: 0,
                  }}
                >
                  {step.tag}
                </span>
              )}
            </div>
            {step.description && (
              <FitText
                text={step.description}
                baseFontSize={s(vt.descriptionFontSize)}
                maxWeightedLength={vt.descriptionMaxWeightedLength}
                maxLines={vt.descriptionMaxLines}
                fontWeight={400}
                color={isHighlighted ? theme.textPrimary : theme.textSecondary}
                emphasis={step.emphasis}
                cues={cues}
                theme={theme}
                style={{ marginTop: s(vt.descriptionMarginTop) }}
              />
            )}
          </div>

          {!isPortrait &&
            metricBoxWidth > 0 &&
            (step.metricValue ? (
              <div
                style={{
                  width: metricBoxWidth,
                  paddingLeft: s(vt.metricBoxPaddingLeft),
                  borderLeft: `1px solid ${theme.borderSubtle}`,
                  textAlign: "right",
                  flexShrink: 0,
                  boxSizing: "border-box",
                }}
              >
                {step.metricLabel && (
                  <FitText
                    text={step.metricLabel}
                    baseFontSize={s(vt.metricLabelFontSize)}
                    maxWeightedLength={14}
                    maxLines={1}
                    lineHeight={1.25}
                    fontFamily={theme.fontMono}
                    color={theme.textMuted}
                    textAlign="right"
                  />
                )}
                <FitText
                  text={step.metricValue}
                  baseFontSize={s(vt.metricValueFontSize)}
                  maxWeightedLength={14}
                  maxLines={1}
                  lineHeight={1.25}
                  fontWeight={700}
                  fontFamily={theme.fontMono}
                  color={isHighlighted ? theme.accentPositive : palette.text}
                  textAlign="right"
                />
              </div>
            ) : (
              <div style={{ width: metricBoxWidth, flexShrink: 0 }} />
            ))}
        </EmphasisWrapper>
      </RevealSlot>
    );
  };

export const StepsScene: React.FC<StepsSceneProps> = ({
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
  const frame = useCurrentFrame();
  const { isPortrait, scale, s } = createSceneMetrics(width, height);
  const st = theme.sceneTheme.StepsScene;

  const isHorizontal =
    !isPortrait &&
    (content.layout === "horizontal"
      ? content.steps.length <= 5
      : content.layout === undefined && content.steps.length <= 4);
  const isDenseLandscape = !isPortrait && content.steps.length >= 5;

  const hasExplicitHighlight = content.steps.some((step) => Boolean(step.highlighted));

  const activeCueStepId = useMemo(() => {
    if (hasExplicitHighlight) return null;
    let latest: { frame: number; stepId: string } | null = null;
    for (const cue of cues) {
      if (cue.frame > frame) continue;
      const step = content.steps.find(
        (item) => item.id === cue.targetId || item.emphasis?.id === cue.targetId,
      );
      if (step && (!latest || cue.frame >= latest.frame)) {
        latest = { frame: cue.frame, stepId: step.id };
      }
    }
    return latest?.stepId ?? null;
  }, [content.steps, cues, frame, hasExplicitHighlight]);

  const hasAnyMetrics = content.steps.some((step) =>
    Boolean(step.metricLabel || step.metricValue),
  );
  const verticalMetricBoxWidth = useMemo(() => {
    if (isPortrait || isHorizontal) return 0;
    const vt = st.vertical;
    const hasMetricValue = content.steps.some((step) => Boolean(step.metricValue));
    if (!hasMetricValue) return 0;
    const valSize = s(vt.metricValueFontSize);
    const lblSize = s(vt.metricLabelFontSize);
    let maxContentW = 0;
    for (const step of content.steps) {
      if (step.metricValue) {
        maxContentW = Math.max(
          maxContentW,
          estimateMonoTextWidth(step.metricValue, valSize),
        );
      }
      if (step.metricLabel) {
        maxContentW = Math.max(
          maxContentW,
          estimateMonoTextWidth(step.metricLabel, lblSize),
        );
      }
    }
    const desired = maxContentW + s(vt.metricBoxPaddingLeft) + s(12);
    return Math.min(
      s(vt.metricBoxMaxWidth),
      Math.max(s(vt.metricBoxMinWidth), desired),
    );
  }, [content.steps, isHorizontal, isPortrait, s, st.vertical]);
  const ht = st.horizontal;
  const horizontalCardHeight = s(
    burnCaptions
      ? hasAnyMetrics
        ? ht.cardHeight.withCaptionsAndMetrics
        : ht.cardHeight.withCaptionsNoMetrics
      : hasAnyMetrics
        ? ht.cardHeight.noCaptionsWithMetrics
        : ht.cardHeight.noCaptionsNoMetrics,
  );

  const summaryPill = content.summary ? (
    <div
      style={{
        fontFamily: theme.fontMono,
        fontSize: s(st.summaryPill.fontSize),
        padding: `${s(st.summaryPill.paddingY)}px ${s(st.summaryPill.paddingX)}px`,
        borderRadius: s(st.summaryPill.borderRadius),
        backgroundColor: theme.bgSurface,
        border: `1px solid ${theme.borderSubtle}`,
        color: theme.textPrimary,
      }}
    >
      <span style={{ color: theme.textSecondary }}>{content.summary.label}: </span>
      <span style={{ color: theme.accentPositive, fontWeight: 700 }}>
        {content.summary.value}
      </span>
    </div>
  ) : undefined;

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
      sceneIndex={sceneIndex}
      totalScenes={totalScenes}
      deckTitle={deckTitle}
      badgeLabel={content.badge ?? "Workflow"}
      templateTag=""
      footerTag={`STEPS / ${content.steps.length}-STAGE PIPELINE`}
      glowVariant="steps"
      brandKit={brandKit}
      chapterTrack={chapterTrack}
    >
      <SceneHeader
        title={content.title}
        subtitle={content.subtitle}
        rightSlot={summaryPill}
        theme={theme}
        scale={scale}
        isPortrait={isPortrait}
      />

      {isHorizontal ? (
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            minHeight: 0,
          }}
        >
          <div
            style={{
              position: "relative",
              width: "100%",
              display: "grid",
              gridTemplateColumns: `repeat(${content.steps.length}, minmax(0, 1fr))`,
              gap: isDenseLandscape ? Math.round(s(ht.gridGap) * 0.7) : s(ht.gridGap),
              alignItems: "stretch",
            }}
          >
            {/* Connecting gradient track line aligned with step badge centers */}
            {content.steps.length > 1 && (
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  top: s(ht.trackTop),
                  left: s(ht.trackInsetX),
                  right: s(ht.trackInsetX),
                  height: s(ht.trackHeight),
                  background: `linear-gradient(90deg, ${theme.accentPrimary}, ${theme.accentSecondary}, ${theme.accentPositive})`,
                  opacity: ht.trackOpacity,
                  pointerEvents: "none",
                  zIndex: 0,
                }}
              />
            )}

            {content.steps.map((step, idx) => (
              <div
                key={step.id}
                style={{
                  position: "relative",
                  zIndex: 1,
                  height: horizontalCardHeight,
                }}
              >
                <StepCard
                  step={step}
                  index={idx}
                  cues={cues}
                  theme={theme}
                  scale={scale}
                  isPortrait={isPortrait}
                  isHorizontal={true}
                  isDenseLandscape={isDenseLandscape}
                  isAutoActive={activeCueStepId === step.id}
                  metricBoxWidth={0}
                />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: s(isDenseLandscape ? st.vertical.denseListGap : st.vertical.listGap),
            minHeight: 0,
          }}
        >
          {content.steps.map((step, idx) => (
            <StepCard
              key={step.id}
              step={step}
              index={idx}
              cues={cues}
              theme={theme}
              scale={scale}
              isPortrait={isPortrait}
              isHorizontal={false}
              isDenseLandscape={isDenseLandscape}
              isAutoActive={activeCueStepId === step.id}
              metricBoxWidth={verticalMetricBoxWidth}
            />
          ))}
        </div>
      )}
    </SceneContainer>
  );
};
