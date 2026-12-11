import React, { useMemo } from "react";
import { useCurrentFrame } from "remotion";
import type { StepsContent, VisualCue } from "../../shared/ir/types";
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
}) => {
    const px = (htmlPx: number) => Math.round(htmlPx * 1.5 * scale);
    const markProgress = useMarkProgress(step.emphasis, cues);
    const isHighlighted = Boolean(step.highlighted || isAutoActive || markProgress > 0.2);
    const palette = getStepBadgePalette(index, theme);
    const badgeText = step.label ?? `0${index + 1}`;

    if (isHorizontal) {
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
              borderRadius: px(16),
              padding: px(24),
              boxShadow: isHighlighted
                ? `0 0 ${px(36)}px ${theme.glowPrimary}`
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
                  gap: px(10),
                  marginBottom: px(20),
                }}
              >
                <div
                  style={{
                    minWidth: px(50),
                    height: px(50),
                    padding: `0 ${px(12)}px`,
                    borderRadius: px(12),
                    backgroundColor: isHighlighted ? theme.accentPrimary : palette.bg,
                    border: `1.5px solid ${isHighlighted ? theme.accentPrimary : palette.border}`,
                    color: isHighlighted
                      ? theme.isDark
                        ? "#001E2C"
                        : "#FFFFFF"
                      : palette.text,
                    fontFamily: theme.fontMono,
                    fontSize: Math.round(28 * scale),
                    fontWeight: 800,
                    letterSpacing: "0.02em",
                    boxShadow: isHighlighted
                      ? `0 0 ${px(22)}px ${theme.glowPrimary}`
                      : `0 4px ${px(14)}px ${palette.shadow}`,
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
                      padding: isHighlighted ? `${px(3)}px ${px(8)}px` : 0,
                      borderRadius: px(6),
                      backgroundColor: isHighlighted
                        ? theme.highlightFill
                        : "transparent",
                      border: isHighlighted
                        ? `1px solid ${theme.borderStrong}`
                        : "none",
                      fontFamily: theme.fontMono,
                      fontSize: Math.round(16 * scale),
                      letterSpacing: "0.1em",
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
                baseFontSize={Math.round(33 * scale)}
                maxWeightedLength={16}
                maxLines={2}
                lineHeight={1.25}
                fontWeight={700}
                fontFamily={theme.fontDisplay}
                color={theme.textHeading}
                emphasis={step.emphasis}
                cues={cues}
                theme={theme}
              />

              {step.description && (
                <FitText
                  text={step.description}
                  baseFontSize={Math.round(23 * scale)}
                  maxWeightedLength={32}
                  maxLines={4}
                  lineHeight={1.55}
                  fontWeight={400}
                  color={isHighlighted ? theme.textPrimary : theme.textSecondary}
                  emphasis={step.emphasis}
                  cues={cues}
                  theme={theme}
                  style={{ marginTop: px(12) }}
                />
              )}
            </div>

            {(step.metricLabel || step.metricValue) && (
              <div
                style={{
                  paddingTop: px(14),
                  marginTop: px(14),
                  borderTop: `1px solid ${isHighlighted ? theme.borderStrong : theme.borderSubtle}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: px(8),
                }}
              >
                <span
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: Math.round(17 * scale),
                    color: isHighlighted ? theme.accentPrimaryLight : theme.textMuted,
                  }}
                >
                  {step.metricLabel ?? "Metric"}
                </span>
                {step.metricValue && (
                  <span
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: Math.round(20 * scale),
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

    return (
      <RevealSlot id={step.id} cues={cues}>
        <EmphasisWrapper
          emphasis={step.emphasis}
          cues={cues}
          theme={theme}
          style={{
            backgroundColor: isHighlighted ? theme.bgElevated : theme.bgSurface,
            border: `1px solid ${isHighlighted ? theme.borderStrong : theme.borderSubtle}`,
            borderRadius: px(14),
            padding: `${Math.round((isPortrait ? 24 : isDenseLandscape ? 14 : 20) * scale)}px ${Math.round((isPortrait ? 28 : 26) * scale)}px`,
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: Math.round(20 * scale),
            boxShadow: isHighlighted
              ? `0 0 ${px(28)}px ${theme.glowPrimary}`
              : undefined,
          }}
        >
          <div
            style={{
              minWidth: Math.round((isPortrait ? 94 : 82) * scale),
              height: Math.round((isPortrait ? 64 : isDenseLandscape ? 50 : 58) * scale),
              padding: `0 ${Math.round(14 * scale)}px`,
              borderRadius: px(11),
              backgroundColor: isHighlighted ? theme.accentPrimary : palette.bg,
              border: `1.5px solid ${isHighlighted ? theme.accentPrimary : palette.border}`,
              color: isHighlighted
                ? theme.isDark
                  ? "#001E2C"
                  : "#FFFFFF"
                : palette.text,
              fontFamily: theme.fontMono,
              fontSize: Math.round((isPortrait ? 28 : 25) * scale),
              fontWeight: 800,
              boxShadow: isHighlighted
                ? `0 0 ${px(20)}px ${theme.glowPrimary}`
                : `0 4px ${px(12)}px ${palette.shadow}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            {badgeText}
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: px(10) }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <FitText
                  text={step.title}
                  baseFontSize={Math.round((isPortrait ? 38 : 34) * scale)}
                  maxWeightedLength={16}
                  maxLines={2}
                  fontWeight={700}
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
                    fontSize: Math.round((isPortrait ? 18 : 16) * scale),
                    color: isHighlighted ? theme.accentPrimaryLight : theme.textMuted,
                    textTransform: "uppercase",
                    letterSpacing: "0.08em",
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
                baseFontSize={Math.round((isPortrait ? 29 : 25) * scale)}
                maxWeightedLength={32}
                maxLines={2}
                fontWeight={400}
                color={isHighlighted ? theme.textPrimary : theme.textSecondary}
                emphasis={step.emphasis}
                cues={cues}
                theme={theme}
                style={{ marginTop: Math.round(6 * scale) }}
              />
            )}
          </div>

          {!isPortrait && step.metricValue && (
            <div
              style={{
                paddingLeft: px(16),
                borderLeft: `1px solid ${theme.borderSubtle}`,
                textAlign: "right",
                flexShrink: 0,
              }}
            >
              {step.metricLabel && (
                <div
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: Math.round(15 * scale),
                    color: theme.textMuted,
                  }}
                >
                  {step.metricLabel}
                </div>
              )}
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: Math.round(20 * scale),
                  fontWeight: 700,
                  color: isHighlighted ? theme.accentPositive : palette.text,
                }}
              >
                {step.metricValue}
              </div>
            </div>
          )}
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
}) => {
  const frame = useCurrentFrame();
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;
  const px = (htmlPx: number) => Math.round(htmlPx * 1.5 * scale);

  const isHorizontal =
    !isPortrait &&
    (content.layout ?? "horizontal") === "horizontal" &&
    content.steps.length <= 4;
  const isDenseLandscape =
    !isPortrait && !isHorizontal && content.steps.length >= 5;

  const hasExplicitHighlight = content.steps.some((s) => Boolean(s.highlighted));

  const activeCueStepId = useMemo(() => {
    if (hasExplicitHighlight) return null;
    let latest: { frame: number; stepId: string } | null = null;
    for (const cue of cues) {
      if (cue.frame > frame) continue;
      const step = content.steps.find(
        (s) => s.id === cue.targetId || s.emphasis?.id === cue.targetId,
      );
      if (step && (!latest || cue.frame >= latest.frame)) {
        latest = { frame: cue.frame, stepId: step.id };
      }
    }
    return latest?.stepId ?? null;
  }, [content.steps, cues, frame, hasExplicitHighlight]);

  const hasAnyMetrics = content.steps.some((s) =>
    Boolean(s.metricLabel || s.metricValue),
  );
  const horizontalCardHeight = px(
    burnCaptions
      ? hasAnyMetrics
        ? 315
        : 275
      : hasAnyMetrics
        ? 350
        : 305,
  );

  const summaryPill = content.summary ? (
    <div
      style={{
        fontFamily: theme.fontMono,
        fontSize: Math.round((isPortrait ? 20 : 18) * scale),
        padding: `${px(8)}px ${px(14)}px`,
        borderRadius: px(8),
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
              gap: px(22),
              alignItems: "stretch",
            }}
          >
            {/* Connecting gradient track line aligned with step badge centers */}
            {content.steps.length > 1 && (
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  top: px(24 + 25),
                  left: px(48),
                  right: px(48),
                  height: px(2),
                  background: `linear-gradient(90deg, ${theme.accentPrimary}, ${theme.accentSecondary}, ${theme.accentPositive})`,
                  opacity: 0.42,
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
            gap: Math.round(
              (isPortrait ? 22 : isDenseLandscape ? 12 : 18) * scale,
            ),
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
            />
          ))}
        </div>
      )}
    </SceneContainer>
  );
};
