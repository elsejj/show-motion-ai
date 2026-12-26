import React from "react";
import type { ChapterTrackState } from "../../shared/hydration/chapters";
import type {
  BrandKitConfig,
  TimelineContent,
  TimelineMilestoneStatus,
  VisualCue,
} from "../../shared/ir/types";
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

export interface TimelineSceneProps {
  content: TimelineContent;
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

function resolveStatusPalette(
  status: TimelineMilestoneStatus | undefined,
  highlighted: boolean,
  theme: ThemeTokens,
) {
  if (highlighted || status === "active") {
    return {
      nodeBg: theme.accentPrimary,
      nodeBorder: theme.accentPrimaryLight,
      pillText: theme.accentPrimaryLight,
      pillBg: theme.highlightFill,
      cardBorder: theme.borderStrong,
      cardBg: theme.bgElevated,
      glow: theme.glowPrimary,
    };
  }
  if (status === "done") {
    return {
      nodeBg: theme.accentPositive,
      nodeBorder: theme.accentPositive,
      pillText: theme.accentPositive,
      pillBg: theme.glowPositive,
      cardBorder: theme.borderSubtle,
      cardBg: theme.bgSurface,
      glow: theme.glowPositive,
    };
  }
  return {
    nodeBg: theme.bgBadge,
    nodeBorder: theme.textMuted,
    pillText: theme.textSecondary,
    pillBg: theme.bgBadge,
    cardBorder: theme.borderSubtle,
    cardBg: theme.bgSurface,
    glow: theme.glowSecondary,
  };
}

export const TimelineScene: React.FC<TimelineSceneProps> = ({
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
  const st = theme.sceneTheme.TimelineScene;

  const isHorizontal =
    !isPortrait &&
    content.orientation !== "vertical" &&
    content.milestones.length <= 5;

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
      sceneIndex={sceneIndex}
      totalScenes={totalScenes}
      deckTitle={deckTitle}
      badgeLabel={content.badge}
      templateTag=""
      bgPattern="grid"
      glowVariant="timeline"
      brandKit={brandKit}
      chapterTrack={chapterTrack}
    >
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          minHeight: 0,
        }}
      >
        <SceneHeader
          title={content.title}
          subtitle={content.subtitle}
          theme={theme}
          scale={scale}
          isPortrait={isPortrait}
          rightSlot={
            content.summary ? (
              <div
                style={{
                  padding: `${s(8)}px ${s(14)}px`,
                  borderRadius: s(10),
                  backgroundColor: theme.bgSurface,
                  border: `1px solid ${theme.borderStrong}`,
                  fontFamily: theme.fontMono,
                  fontSize: s(16),
                  display: "flex",
                  alignItems: "center",
                  gap: s(8),
                }}
              >
                <span style={{ color: theme.textMuted }}>{content.summary.label}</span>
                <span style={{ color: theme.accentPrimaryLight, fontWeight: 700 }}>
                  {content.summary.value}
                </span>
              </div>
            ) : undefined
          }
        />

        {isHorizontal ? (
          <div
            style={{
              flex: 1,
              position: "relative",
              display: "grid",
              gridTemplateColumns: `repeat(${content.milestones.length}, minmax(0, 1fr))`,
              gap: s(18),
              alignItems: "center",
              minHeight: 0,
            }}
          >
            {/* Horizontal connecting axis */}
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                top: s(28),
                left: s(24),
                right: s(24),
                height: 3,
                background: `linear-gradient(90deg, ${theme.accentPositive}, ${theme.accentPrimary}, ${theme.accentSecondary})`,
                opacity: st.railColorOpacity,
                borderRadius: 999,
              }}
            />

            {content.milestones.map((ms) => (
              <TimelineMilestoneItem
                key={ms.id}
                milestone={ms}
                isHorizontal
                cues={cues}
                theme={theme}
                scale={scale}
                isPortrait={isPortrait}
              />
            ))}
          </div>
        ) : (
          <div
            style={{
              flex: 1,
              position: "relative",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: s(content.milestones.length >= 5 ? 10 : 14),
              paddingLeft: s(28),
              minHeight: 0,
            }}
          >
            {/* Vertical connecting axis */}
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                left: s(11),
                top: s(18),
                bottom: s(18),
                width: 3,
                background: `linear-gradient(180deg, ${theme.accentPositive}, ${theme.accentPrimary}, ${theme.accentSecondary})`,
                opacity: st.railColorOpacity,
                borderRadius: 999,
              }}
            />

            {content.milestones.map((ms) => (
              <TimelineMilestoneItem
                key={ms.id}
                milestone={ms}
                isHorizontal={false}
                cues={cues}
                theme={theme}
                scale={scale}
                isPortrait={isPortrait}
              />
            ))}
          </div>
        )}
      </div>
    </SceneContainer>
  );
};

const TimelineMilestoneItem: React.FC<{
  milestone: TimelineContent["milestones"][number];
  isHorizontal: boolean;
  cues: VisualCue[];
  theme: ThemeTokens;
  scale: number;
  isPortrait: boolean;
}> = ({ milestone, isHorizontal, cues, theme, scale, isPortrait }) => {
  const st = theme.sceneTheme.TimelineScene;
  const s = (val: ResponsiveValue<number>) => scaleThemeValue(val, isPortrait, scale);
  const markProgress = useMarkProgress(milestone.emphasis, cues);
  const isHighlighted = Boolean(milestone.highlighted || markProgress > 0.2);
  const palette = resolveStatusPalette(milestone.status, isHighlighted, theme);
  const nodeSize = s(st.nodeSize);

  return (
    <RevealSlot
      id={milestone.id}
      cues={cues}
      style={{
        height: isHorizontal ? "100%" : undefined,
        display: "flex",
        flexDirection: isHorizontal ? "column" : "row",
        alignItems: isHorizontal ? "stretch" : "center",
        gap: s(isHorizontal ? 14 : 18),
        position: "relative",
        minHeight: 0,
      }}
    >
      {/* Timeline Node */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: s(10),
          flexShrink: 0,
          ...(isHorizontal
            ? { height: s(56) }
            : { marginLeft: -s(28) }),
        }}
      >
        <div
          style={{
            width: nodeSize,
            height: nodeSize,
            borderRadius: "50%",
            backgroundColor: palette.nodeBg,
            border: `3px solid ${palette.nodeBorder}`,
            boxShadow: isHighlighted ? `0 0 ${s(16)}px ${palette.nodeBg}` : undefined,
            flexShrink: 0,
          }}
        />
        {isHorizontal && (
          <span
            style={{
              padding: `${s(4)}px ${s(10)}px`,
              borderRadius: 999,
              backgroundColor: palette.pillBg,
              border: `1px solid ${palette.cardBorder}`,
              fontFamily: theme.fontMono,
              fontSize: s(st.card.timeFontSize),
              fontWeight: 700,
              color: palette.pillText,
              whiteSpace: "nowrap",
            }}
          >
            {milestone.timeLabel}
          </span>
        )}
      </div>

      {/* Milestone Card */}
      <EmphasisWrapper
        emphasis={milestone.emphasis}
        cues={cues}
        theme={theme}
        style={{
          flex: 1,
          backgroundColor: palette.cardBg,
          border: `1px solid ${palette.cardBorder}`,
          borderRadius: s(st.card.borderRadius),
          padding: s(st.card.padding),
          boxShadow: isHighlighted
            ? `0 0 ${s(st.card.highlightGlowBlur)}px ${palette.glow}`
            : undefined,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: s(st.card.gap),
          minHeight: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: s(8),
          }}
        >
          {!isHorizontal && (
            <span
              style={{
                fontFamily: theme.fontMono,
                fontSize: s(st.card.timeFontSize),
                fontWeight: 700,
                color: palette.pillText,
              }}
            >
              {milestone.timeLabel}
            </span>
          )}
          {milestone.tag && (
            <span
              style={{
                fontFamily: theme.fontMono,
                fontSize: s(st.card.tagFontSize),
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                color: theme.textMuted,
              }}
            >
              {milestone.tag}
            </span>
          )}
        </div>

        <FitText
          text={milestone.title}
          baseFontSize={s(st.card.titleFontSize)}
          maxWeightedLength={st.card.titleMaxWeightedLength}
          maxLines={st.card.titleMaxLines}
          fontWeight={700}
          fontFamily={theme.fontDisplay}
          color={theme.textHeading}
          emphasis={milestone.emphasis}
          cues={cues}
          theme={theme}
        />

        {milestone.description && (
          <FitText
            text={milestone.description}
            baseFontSize={s(st.card.descFontSize)}
            maxWeightedLength={st.card.descMaxWeightedLength}
            maxLines={st.card.descMaxLines}
            lineHeight={1.45}
            color={theme.textSecondary}
            emphasis={milestone.emphasis}
            cues={cues}
            theme={theme}
          />
        )}
      </EmphasisWrapper>
    </RevealSlot>
  );
};
